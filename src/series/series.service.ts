import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EntityManager } from 'typeorm';
import { decodeCursor, encodeCursor } from '../common/concurrency';
import { ApiError } from '../common/errors/api-error';
import type { Session as StaffSession } from '../common/interfaces/session.interface';
import type { AppConfig } from '../config/app-config';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { OutboxService } from '../messaging/outbox.service';
import { cancelSessions } from '../sessions/cancellation';
import { Session } from '../sessions/entities/session.entity';
import type { Warning } from '../sessions/interfaces/warning.interface';
import { localDateOf, toInstant } from '../sessions/local-time';
import { leaderOverlaps } from '../sessions/overlaps';
import { activeActivity } from '../sessions/sessions.service';
import { visibilityOf, visibleOnly } from '../sessions/visibility';
import { WriteChecksService } from '../sessions/write-checks.service';
import type { ChangeSeriesDto } from './dto/change-series.dto';
import type { CreateSeriesDto } from './dto/create-series.dto';
import type { EndSeriesDto } from './dto/end-series.dto';
import type { ListSeriesDto } from './dto/list-series.dto';
import { Series } from './entities/series.entity';
import { generate } from './generate';
import type { SeriesChange } from './interfaces/series-change.interface';
import type { SeriesView } from './interfaces/series-view.interface';
import { addDays, occurrences } from './recurrence';
import { ruleColumns, ruleFrom, ruleOf } from './rules';

/** Repeat rules that write their sessions ahead (FR-005, R-1002). */
@Injectable()
export class SeriesService {
  constructor(
    private readonly checks: WriteChecksService,
    private readonly outbox: OutboxService,
    private readonly transaction: TenantTransaction,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  async list(auth: StaffSession, q: ListSeriesDto): Promise<{ items: SeriesView[]; nextCursor: string | null }> {
    const limit = q.limit ?? 50;
    const after = decodeCursor(q.cursor);
    return this.transaction.run(auth.tenantId, async (em) => {
      const query = visibleOnly(em.createQueryBuilder(Series, 's'), 's', visibilityOf(auth));
      if (q.activityId) query.andWhere('s.activityId = :activityId', { activityId: q.activityId });
      if (q.branchId) query.andWhere('s.branchId = :branchId', { branchId: q.branchId });
      if (q.status) query.andWhere('s.status = :status', { status: q.status });
      if (after) query.andWhere('(s.firstDate, s.id) > (CAST(:afterKey AS date), CAST(:afterId AS uuid))', { afterKey: after[0], afterId: after[1] });
      const rows = await query.orderBy('s.firstDate').addOrderBy('s.id').limit(limit + 1).getMany();
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return { items: page.map(view), nextCursor: rows.length > limit && last ? encodeCursor(last.firstDate, last.id) : null };
    });
  }

  async get(auth: StaffSession, seriesId: string): Promise<SeriesView> {
    return this.transaction.run(auth.tenantId, async (em) => view(await findVisible(em, auth, seriesId)));
  }

  async create(auth: StaffSession, dto: CreateSeriesDto): Promise<{ series: SeriesView; generated: number; warnings: Warning[] }> {
    const rule = ruleOf(dto.rule);
    if (dto.endTime <= dto.startTime) throw ApiError.unprocessable('end-before-start', 'The session ends before it starts');
    if (dto.lastDate && dto.lastDate < dto.firstDate) throw ApiError.badRequest(['lastDate']);
    const { timezone } = await this.checks.check(auth, { branchId: dto.branchId, leaderStaffId: dto.leaderStaffId });
    const today = localDateOf(new Date(), timezone);
    const id = randomUUID();
    return this.transaction.run(auth.tenantId, async (em) => {
      await activeActivity(em, dto.activityId);
      await em.insert(Series, {
        id,
        tenantId: auth.tenantId,
        activityId: dto.activityId,
        branchId: dto.branchId,
        ...ruleColumns(rule),
        startTime: dto.startTime,
        endTime: dto.endTime,
        leaderStaffId: dto.leaderStaffId,
        capacity: dto.capacity,
        firstDate: dto.firstDate,
        lastDate: dto.lastDate ?? null,
        timezone,
        generatedThrough: addDays(dto.firstDate, -1),
        previousSeriesId: null,
      });
      const row = await em.findOneByOrFail(Series, { id });
      const ids = await generate(em, row, dto.firstDate > today ? dto.firstDate : today, this.windowEnd(today));
      await this.outbox.announce(em, {
        tenantId: auth.tenantId,
        eventType: 'scheduling.series.created',
        actor: { type: 'STAFF', staffId: auth.staffId },
        payload: { seriesId: id, activityId: dto.activityId, branchId: dto.branchId, firstDate: dto.firstDate, lastDate: dto.lastDate ?? null },
      });
      return { series: view(await em.findOneByOrFail(Series, { id })), generated: ids.length, warnings: await leaderOverlaps(em, ids) };
    });
  }

  /**
   * "From D on" (R-1011): the series ends at D - 1 and a new one starts at D.
   * Its sessions on or after D that were not edited one by one move to the new
   * series when the new rule still produces their date (bookings kept), are
   * cancelled when it does not, and missing dates are written. Sessions edited
   * or cancelled one by one pass to the new series as they are, so their dates
   * are not written again and ending it reaches them (FR-008). Any session
   * left below its bookings refuses the whole change.
   */
  async change(auth: StaffSession, seriesId: string, version: number, dto: ChangeSeriesDto): Promise<SeriesChange> {
    const rule = dto.rule ? ruleOf(dto.rule) : undefined;
    const before = await this.transaction.run(auth.tenantId, (em) => findVisible(em, auth, seriesId));
    const { timezone } = await this.checks.check(auth, { branchId: before.branchId, leaderStaffId: dto.leaderStaffId });
    const today = localDateOf(new Date(), timezone);
    // ponytail: a change from the series' first day or earlier is refused; end it and create a new one.
    if (dto.fromDate < today || dto.fromDate <= before.firstDate) throw ApiError.badRequest(['fromDate']);
    const actor = { type: 'STAFF' as const, staffId: auth.staffId };
    return this.transaction.run(auth.tenantId, async (em) => {
      const old = await findVisible(em, auth, seriesId, true);
      if (old.version !== version) throw ApiError.preconditionFailed();
      if (old.lastDate !== null && old.lastDate < dto.fromDate) throw ApiError.conflict('series-ended', 'The series ends before that date');
      const next = {
        ...(rule ? ruleColumns(rule) : ruleColumns(ruleFrom(old))),
        startTime: dto.startTime ?? old.startTime.slice(0, 5),
        endTime: dto.endTime ?? old.endTime.slice(0, 5),
        leaderStaffId: dto.leaderStaffId ?? old.leaderStaffId,
        capacity: dto.capacity ?? old.capacity,
        lastDate: dto.lastDate ?? old.lastDate,
      };
      if (next.endTime <= next.startTime) throw ApiError.unprocessable('end-before-start', 'The session ends before it starts');
      if (next.lastDate !== null && next.lastDate < dto.fromDate) throw ApiError.badRequest(['lastDate']);

      const oldLast = addDays(dto.fromDate, -1);
      await em.update(Series, { id: old.id }, { lastDate: oldLast, status: statusFor(oldLast, old.generatedThrough), version: () => 'version + 1', updatedAt: () => 'now()' });
      const id = randomUUID();
      await em.insert(Series, {
        id,
        tenantId: auth.tenantId,
        activityId: old.activityId,
        branchId: old.branchId,
        ...next,
        firstDate: dto.fromDate,
        timezone,
        generatedThrough: addDays(dto.fromDate, -1),
        leaderInactive: next.leaderStaffId === old.leaderStaffId && old.leaderInactive,
        previousSeriesId: old.id,
      });
      const fresh = await em.findOneByOrFail(Series, { id });
      const changedFields = [
        ...(rule ? ['rule'] : []),
        ...(['startTime', 'endTime', 'leaderStaffId', 'capacity', 'lastDate'] as const).filter((k) => fresh[k] !== old[k]),
      ];

      const affected = await em
        .createQueryBuilder(Session, 's')
        .where("s.seriesId = :seriesId AND s.localDate >= :from AND s.status = 'SCHEDULED' AND NOT s.detached", { seriesId: old.id, from: dto.fromDate })
        .getMany();
      const horizon = affected.reduce((max, x) => (x.localDate > max ? x.localDate : max), this.windowEnd(today));
      const produced = new Set(occurrences({ rule: ruleFrom(fresh), firstDate: fresh.firstDate, lastDate: fresh.lastDate }, dto.fromDate, horizon));
      const [kept, dropped] = [affected.filter((x) => produced.has(x.localDate)), affected.filter((x) => !produced.has(x.localDate))];
      const below = kept.filter((x) => x.bookedCount > next.capacity);
      if (below.length) {
        throw ApiError.conflict('below-booked', 'Some sessions have more bookings than the new capacity', {
          sessions: below.map((x) => ({ sessionId: x.id, localDate: x.localDate, booked: x.bookedCount })),
        });
      }
      for (const x of kept) {
        await em.update(Session, { id: x.id }, {
          seriesId: id,
          startTime: next.startTime,
          endTime: next.endTime,
          startsAt: toInstant(x.localDate, next.startTime, timezone),
          endsAt: toInstant(x.localDate, next.endTime, timezone),
          leaderStaffId: next.leaderStaffId,
          capacity: next.capacity,
          ...(next.leaderStaffId !== x.leaderStaffId ? { leaderInactive: false } : {}),
          version: () => 'version + 1',
          updatedAt: () => 'now()',
        });
      }
      // Those the rule drops stay with the old series: a later change may write their dates again.
      await em
        .createQueryBuilder()
        .update(Session)
        .set({ seriesId: id })
        .where("series_id = :old AND series_date >= :from AND (detached OR status = 'CANCELLED')", { old: old.id, from: dto.fromDate })
        .execute();
      const cancelled = await cancelSessions(em, this.outbox, auth.tenantId, dropped.map((x) => x.id), actor);
      const generated = await generate(em, fresh, dto.fromDate > today ? dto.fromDate : today, this.windowEnd(today));
      await this.outbox.announce(em, {
        tenantId: auth.tenantId,
        eventType: 'scheduling.series.changed',
        actor,
        payload: { seriesId: id, previousSeriesId: old.id, fromDate: dto.fromDate, changedFields },
      });
      return {
        series: view(await em.findOneByOrFail(Series, { id })),
        updated: kept.length,
        cancelled: cancelled.length,
        generated: generated.length,
        warnings: await leaderOverlaps(em, [...kept.map((x) => x.id), ...generated]),
      };
    });
  }

  /** Ends the series at `lastDate` (US5-5): its sessions after it are cancelled, edited ones too. Idempotent. */
  async end(auth: StaffSession, seriesId: string, version: number, dto: EndSeriesDto): Promise<SeriesView> {
    return this.transaction.run(auth.tenantId, async (em) => {
      const s = await findVisible(em, auth, seriesId, true);
      if (s.lastDate === dto.lastDate) return view(s);
      if (s.version !== version) throw ApiError.preconditionFailed();
      if (dto.lastDate < s.firstDate) throw ApiError.badRequest(['lastDate']);
      const later = await em
        .createQueryBuilder(Session, 'x')
        .select('x.id', 'id')
        .where("x.seriesId = :seriesId AND x.localDate > :lastDate AND x.status = 'SCHEDULED'", { seriesId, lastDate: dto.lastDate })
        .getRawMany<{ id: string }>();
      await em.update(Series, { id: s.id }, { lastDate: dto.lastDate, status: statusFor(dto.lastDate, s.generatedThrough), version: () => 'version + 1', updatedAt: () => 'now()' });
      const actor = { type: 'STAFF' as const, staffId: auth.staffId };
      await cancelSessions(em, this.outbox, auth.tenantId, later.map((r) => r.id), actor);
      await this.outbox.announce(em, { tenantId: auth.tenantId, eventType: 'scheduling.series.ended', actor, payload: { seriesId, lastDate: dto.lastDate } });
      return view(await em.findOneByOrFail(Series, { id: seriesId }));
    });
  }

  /** The last date sessions are written for: today plus the session window (R-1002). */
  windowEnd(today: string): string {
    return addDays(today, this.config.get('SESSION_WINDOW_DAYS', { infer: true }));
  }
}

/** Ended once every date through `lastDate` is written; until then the scheduler still writes them. */
const statusFor = (lastDate: string, generatedThrough: string): Series['status'] => (lastDate <= generatedThrough ? 'ENDED' : 'ACTIVE');

export async function findVisible(em: EntityManager, auth: StaffSession, seriesId: string, lock = false): Promise<Series> {
  const query = visibleOnly(em.createQueryBuilder(Series, 's'), 's', visibilityOf(auth)).andWhere('s.id = :seriesId', { seriesId });
  if (lock) query.setLock('pessimistic_write');
  const row = await query.getOne();
  if (!row) throw ApiError.notFound();
  return row;
}

export function view(s: Series): SeriesView {
  return {
    seriesId: s.id,
    activityId: s.activityId,
    branchId: s.branchId,
    rule: ruleFrom(s),
    startTime: s.startTime.slice(0, 5),
    endTime: s.endTime.slice(0, 5),
    leaderStaffId: s.leaderStaffId,
    capacity: s.capacity,
    firstDate: s.firstDate,
    lastDate: s.lastDate,
    timezone: s.timezone,
    generatedThrough: s.generatedThrough,
    status: s.status,
    previousSeriesId: s.previousSeriesId,
    version: s.version,
  };
}
