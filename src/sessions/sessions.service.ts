import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import { Activity } from '../activities/entities/activity.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { decodeCursor, encodeCursor } from '../common/concurrency';
import { ApiError } from '../common/errors/api-error';
import type { Session as StaffSession } from '../common/interfaces/session.interface';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { OutboxService } from '../messaging/outbox.service';
import { addDays } from '../series/recurrence';
import { cancelSessions } from './cancellation';
import type { ChangeSessionDto } from './dto/change-session.dto';
import type { ListSessionsDto } from './dto/list-sessions.dto';
import type { ScheduleSessionDto } from './dto/schedule-session.dto';
import { Session } from './entities/session.entity';
import type { Attendee, Attendees } from './interfaces/attendee.interface';
import type { Labels } from './interfaces/labels.interface';
import type { SessionView } from './interfaces/session-view.interface';
import type { Warning } from './interfaces/warning.interface';
import { LabelsService } from './labels.service';
import { toInstant } from './local-time';
import { leaderOverlaps, overlapping } from './overlaps';
import { visibilityOf, visibleOnly } from './visibility';
import { WriteChecksService } from './write-checks.service';

/** The staff timetable can ask for at most this many days at once. */
const MAX_RANGE_DAYS = 62;

/** Single sessions and the staff timetable (FR-004, FR-024, FR-025). */
@Injectable()
export class SessionsService {
  constructor(
    private readonly checks: WriteChecksService,
    private readonly labels: LabelsService,
    private readonly outbox: OutboxService,
    private readonly transaction: TenantTransaction,
  ) {}

  /** `leaderInactive=true` is the list of sessions ahead needing a new leader (Q7): for those who can assign one, with no date limit unless asked. */
  async list(auth: StaffSession, q: ListSessionsDto): Promise<{ items: SessionView[]; nextCursor: string | null }> {
    if (q.leaderInactive && !auth.perms.includes('sessions.write')) throw ApiError.forbidden();
    // A day back in UTC, so a session still ahead tonight in the gym's own zone is not missed; startsAt decides.
    const from = q.from ?? addDays(new Date().toISOString().slice(0, 10), q.leaderInactive ? -1 : 0);
    const to = q.to ?? addDays(from, MAX_RANGE_DAYS);
    if (to < from || addDays(from, MAX_RANGE_DAYS) < to) throw ApiError.badRequest(['to']);
    const limit = q.limit ?? 200;
    const after = decodeCursor(q.cursor);
    const page = await this.transaction.run(auth.tenantId, async (em) => {
      const query = visibleOnly(em.createQueryBuilder(Session, 's'), 's', visibilityOf(auth))
        .andWhere('s.localDate >= :from', { from });
      if (q.to || !q.leaderInactive) query.andWhere('s.localDate <= :to', { to });
      if (q.leaderInactive) query.andWhere("s.startsAt > now() AND s.status = 'SCHEDULED'");
      if (q.branchId) query.andWhere('s.branchId = :branchId', { branchId: q.branchId });
      if (q.activityId) query.andWhere('s.activityId = :activityId', { activityId: q.activityId });
      if (q.leaderStaffId) query.andWhere('s.leaderStaffId = :leaderStaffId', { leaderStaffId: q.leaderStaffId });
      if (q.status) query.andWhere('s.status = :status', { status: q.status });
      if (q.leaderInactive !== undefined) query.andWhere('s.leaderInactive = :leaderInactive', { leaderInactive: q.leaderInactive });
      if (after) query.andWhere('(s.startsAt, s.id) > (CAST(:afterAt AS timestamptz), CAST(:afterId AS uuid))', { afterAt: after[0], afterId: after[1] });
      const rows = await query.orderBy('s.startsAt').addOrderBy('s.id').limit(limit + 1).getMany();
      const shown = rows.slice(0, limit);
      return { rows: shown, more: rows.length > limit, ...(await this.decorations(em, shown)) };
    });
    const labels = await this.labels.for(auth.tenantId, { branchIds: page.rows.length > 0, staffIds: page.rows.map((r) => r.leaderStaffId) });
    const last = page.rows[page.rows.length - 1];
    return {
      items: page.rows.map((r) => view(r, page.names, page.overlaps, labels)),
      nextCursor: page.more && last ? encodeCursor(last.startsAt.toISOString(), last.id) : null,
    };
  }

  async get(auth: StaffSession, sessionId: string): Promise<SessionView> {
    const found = await this.transaction.run(auth.tenantId, async (em) => {
      const row = await findVisible(em, auth, sessionId);
      return { row, ...(await this.decorations(em, [row])) };
    });
    const labels = await this.labels.for(auth.tenantId, { branchIds: true, staffIds: [found.row.leaderStaffId] });
    return view(found.row, found.names, found.overlaps, labels);
  }

  /** Who is coming, and who gave up the place, under the same visibility as the session (US4-3). */
  async attendees(auth: StaffSession, sessionId: string): Promise<Attendees> {
    const rows = await this.transaction.run(auth.tenantId, async (em) => {
      await findVisible(em, auth, sessionId);
      return em.find(Booking, { where: { sessionId }, order: { bookedAt: 'ASC', id: 'ASC' } });
    });
    const labels = await this.labels.for(auth.tenantId, {
      clientIds: [...new Set(rows.map((b) => b.clientId))],
      staffIds: [...new Set(rows.flatMap((b) => (b.bookedByStaffId ? [b.bookedByStaffId] : [])))],
    });
    const line = (b: Booking): Attendee => ({
      bookingId: b.id,
      clientId: b.clientId,
      clientName: labels.client(b.clientId),
      bookedAt: b.bookedAt.toISOString(),
      bookedByType: b.bookedByType,
      bookedByStaffName: b.bookedByStaffId ? labels.staff(b.bookedByStaffId) : null,
      ...(b.status === 'ACTIVE' ? {} : { endedAt: b.endedAt?.toISOString(), endedAs: b.status === 'CANCELLED_BY_CLIENT' ? ('CLIENT' as const) : ('GYM' as const) }),
    });
    return { active: rows.filter((b) => b.status === 'ACTIVE').map(line), cancelled: rows.filter((b) => b.status !== 'ACTIVE').map(line) };
  }

  async schedule(auth: StaffSession, dto: ScheduleSessionDto): Promise<{ session: SessionView; warnings: Warning[] }> {
    if (dto.endTime <= dto.startTime) throw ApiError.unprocessable('end-before-start', 'The session ends before it starts');
    const { timezone } = await this.checks.check(auth, { branchId: dto.branchId, leaderStaffId: dto.leaderStaffId });
    const id = randomUUID();
    const written = await this.transaction.run(auth.tenantId, async (em) => {
      await activeActivity(em, dto.activityId);
      await em.insert(Session, {
        id,
        tenantId: auth.tenantId,
        activityId: dto.activityId,
        branchId: dto.branchId,
        seriesId: null,
        localDate: dto.localDate,
        startTime: dto.startTime,
        endTime: dto.endTime,
        startsAt: toInstant(dto.localDate, dto.startTime, timezone),
        endsAt: toInstant(dto.localDate, dto.endTime, timezone),
        leaderStaffId: dto.leaderStaffId,
        capacity: dto.capacity,
      });
      await this.outbox.announce(em, {
        tenantId: auth.tenantId,
        eventType: 'scheduling.session.scheduled',
        actor: { type: 'STAFF', staffId: auth.staffId },
        payload: { sessionId: id, activityId: dto.activityId, branchId: dto.branchId, localDate: dto.localDate, startTime: dto.startTime },
      });
      const row = await em.findOneByOrFail(Session, { id });
      return { row, warnings: await leaderOverlaps(em, [id]), ...(await this.decorations(em, [row])) };
    });
    const labels = await this.labels.for(auth.tenantId, { branchIds: true, staffIds: [dto.leaderStaffId] });
    return { session: view(written.row, written.names, written.overlaps, labels), warnings: written.warnings };
  }

  /**
   * One session's leader, time or capacity (FR-008): it leaves its series'
   * edits for good (`detached`). Not once started; never below its bookings.
   */
  async change(auth: StaffSession, sessionId: string, version: number, dto: ChangeSessionDto): Promise<{ session: SessionView; warnings: Warning[] }> {
    const before = await this.transaction.run(auth.tenantId, (em) => findVisible(em, auth, sessionId));
    const { timezone } = await this.checks.check(auth, { branchId: before.branchId, leaderStaffId: dto.leaderStaffId });
    const written = await this.transaction.run(auth.tenantId, async (em) => {
      const row = await findVisible(em, auth, sessionId, true);
      if (row.version !== version) throw ApiError.preconditionFailed();
      if (row.status !== 'SCHEDULED') throw ApiError.conflict('session-cancelled', 'The session was cancelled');
      if (row.startsAt <= new Date()) throw ApiError.conflict('session-started', 'The session has already started');
      const next = {
        localDate: dto.localDate ?? row.localDate,
        startTime: dto.startTime ?? row.startTime.slice(0, 5),
        endTime: dto.endTime ?? row.endTime.slice(0, 5),
        leaderStaffId: dto.leaderStaffId ?? row.leaderStaffId,
        capacity: dto.capacity ?? row.capacity,
      };
      if (next.endTime <= next.startTime) throw ApiError.unprocessable('end-before-start', 'The session ends before it starts');
      if (next.capacity < row.bookedCount) throw ApiError.conflict('below-booked', 'The capacity is below the places already booked', { booked: row.bookedCount });
      const changed = (Object.keys(next) as Array<keyof typeof next>).filter((k) => String(next[k]) !== String(k === 'startTime' || k === 'endTime' ? row[k].slice(0, 5) : row[k]));
      if (changed.length) {
        await em.update(Session, { id: sessionId }, {
          ...next,
          startsAt: toInstant(next.localDate, next.startTime, timezone),
          endsAt: toInstant(next.localDate, next.endTime, timezone),
          detached: true,
          ...(changed.includes('leaderStaffId') ? { leaderInactive: false } : {}),
          version: () => 'version + 1',
          updatedAt: () => 'now()',
        });
        await this.outbox.announce(em, {
          tenantId: auth.tenantId,
          eventType: 'scheduling.session.changed',
          actor: { type: 'STAFF', staffId: auth.staffId },
          payload: { sessionId, seriesId: row.seriesId, changedFields: changed },
        });
      }
      const now = await em.findOneByOrFail(Session, { id: sessionId });
      return { row: now, warnings: changed.length ? await leaderOverlaps(em, [sessionId]) : [], ...(await this.decorations(em, [now])) };
    });
    const labels = await this.labels.for(auth.tenantId, { branchIds: true, staffIds: [written.row.leaderStaffId] });
    return { session: view(written.row, written.names, written.overlaps, labels), warnings: written.warnings };
  }

  /** Cancels the session and its places (FR-012, FR-013); kept, with who and when. Idempotent. */
  async cancel(auth: StaffSession, sessionId: string, version: number): Promise<SessionView> {
    const done = await this.transaction.run(auth.tenantId, async (em) => {
      const row = await findVisible(em, auth, sessionId, true);
      if (row.status === 'SCHEDULED') {
        if (row.version !== version) throw ApiError.preconditionFailed();
        await cancelSessions(em, this.outbox, auth.tenantId, [sessionId], { type: 'STAFF', staffId: auth.staffId });
      }
      const now = await em.findOneByOrFail(Session, { id: sessionId });
      return { row: now, ...(await this.decorations(em, [now])) };
    });
    const labels = await this.labels.for(auth.tenantId, { branchIds: true, staffIds: [done.row.leaderStaffId] });
    return view(done.row, done.names, done.overlaps, labels);
  }

  /** Activity names and leader overlaps for a page of rows, in the same transaction. */
  private async decorations(em: EntityManager, rows: Session[]): Promise<{ names: Map<string, string>; overlaps: Set<string> }> {
    if (!rows.length) return { names: new Map(), overlaps: new Set() };
    const activities = await em.find(Activity, { where: { id: In([...new Set(rows.map((r) => r.activityId))]) } });
    return { names: new Map(activities.map((a) => [a.id, a.name])), overlaps: await overlapping(em, rows.map((r) => r.id)) };
  }
}

/** The activity exists in this gym and is active; an archived one is `422 activity-archived`. */
export async function activeActivity(em: EntityManager, activityId: string): Promise<Activity> {
  const activity = await em.findOneBy(Activity, { id: activityId });
  if (!activity) throw ApiError.notFound();
  if (activity.status !== 'ACTIVE') throw ApiError.unprocessable('activity-archived', 'The activity is archived');
  return activity;
}

/** A session the caller may see, else 404 - never 403 (FR-199a). */
export async function findVisible(em: EntityManager, auth: StaffSession, sessionId: string, lock = false): Promise<Session> {
  const query = visibleOnly(em.createQueryBuilder(Session, 's'), 's', visibilityOf(auth)).andWhere('s.id = :sessionId', { sessionId });
  if (lock) query.setLock('pessimistic_write');
  const row = await query.getOne();
  if (!row) throw ApiError.notFound();
  return row;
}

export function view(r: Session, names: Map<string, string>, overlaps: Set<string>, labels: Labels): SessionView {
  return {
    sessionId: r.id,
    activityId: r.activityId,
    activityName: names.get(r.activityId) ?? '',
    branchId: r.branchId,
    branchName: labels.branch(r.branchId),
    leaderStaffId: r.leaderStaffId,
    leaderName: labels.staff(r.leaderStaffId),
    seriesId: r.seriesId,
    localDate: r.localDate,
    startTime: r.startTime.slice(0, 5),
    endTime: r.endTime.slice(0, 5),
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    capacity: r.capacity,
    booked: r.bookedCount,
    free: Math.max(0, r.capacity - r.bookedCount),
    status: r.status,
    detached: r.detached,
    leaderInactive: r.leaderInactive,
    overlapsLeader: overlaps.has(r.id),
    version: r.version,
  };
}
