import { Injectable } from '@nestjs/common';
import { Activity } from '../activities/entities/activity.entity';
import { BillingClient } from '../clients/billing.client';
import type { Eligibility } from '../clients/interfaces/eligibility.interface';
import { decodeCursor, encodeCursor } from '../common/concurrency';
import type { ClientSession } from '../common/interfaces/client-session.interface';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { Session } from '../sessions/entities/session.entity';
import { LabelsService } from '../sessions/labels.service';
import { horizonDays } from '../settings/horizon';
import type { ClientTimetableDto } from './dto/client-timetable.dto';
import type { MyBookingsDto } from './dto/my-bookings.dto';
import { Booking } from './entities/booking.entity';
import { noticeFor } from './eligibility';
import type { MyBooking, Timetable } from './interfaces/client-views.interface';

/**
 * What the portal reads (FR-022, FR-023). One C33 call per page; when it does
 * not answer the list is still served, with `canBook: null` (R-1009) - booking
 * itself still fails closed.
 */
@Injectable()
export class ClientViewsService {
  constructor(
    private readonly billing: BillingClient,
    private readonly labels: LabelsService,
    private readonly transaction: TenantTransaction,
  ) {}

  async timetable(me: ClientSession, q: ClientTimetableDto): Promise<Timetable> {
    const e = await this.billing.eligibility(me.tenantId, me.clientId).catch(() => null);
    const read = await this.transaction.run(me.tenantId, async (em) => {
      const horizon = await horizonDays(em);
      if (e && !e.active) return { horizon, rows: [], kinds: new Map<string, Activity>(), mine: new Set<string>() };
      const query = em
        .createQueryBuilder(Session, 's')
        .where("s.status = 'SCHEDULED' AND s.startsAt > now() AND s.startsAt < now() + make_interval(days => :horizon)", { horizon });
      if (e) query.andWhere('s.branchId IN (:...branches)', { branches: e.authorizedBranchIds.length ? e.authorizedBranchIds : ['00000000-0000-0000-0000-000000000000'] });
      if (q.from) query.andWhere('s.localDate >= :from', { from: q.from });
      if (q.to) query.andWhere('s.localDate <= :to', { to: q.to });
      if (q.branchId) query.andWhere('s.branchId = :branchId', { branchId: q.branchId });
      if (q.activityId) query.andWhere('s.activityId = :activityId', { activityId: q.activityId });
      const rows = await query.orderBy('s.startsAt').addOrderBy('s.id').limit(1000).getMany();
      const ids = rows.map((r) => r.id);
      const activityIds = [...new Set(rows.map((r) => r.activityId))];
      const kinds = new Map((activityIds.length ? await em.createQueryBuilder(Activity, 'a').where('a.id IN (:...ids)', { ids: activityIds }).getMany() : []).map((a) => [a.id, a]));
      const mine = new Set(
        ids.length
          ? (await em.createQueryBuilder(Booking, 'b').select('b.sessionId', 'id').where("b.clientId = :clientId AND b.status = 'ACTIVE' AND b.sessionId IN (:...ids)", { clientId: me.clientId, ids }).getRawMany<{ id: string }>()).map((r) => r.id)
          : [],
      );
      return { horizon, rows, kinds, mine };
    });
    if (e && !e.active) return { horizonDays: read.horizon, membership: null, reason: 'no-active-membership', items: [] };
    const labels = await this.labels.for(me.tenantId, { branchIds: read.rows.length > 0, staffIds: read.rows.map((r) => r.leaderStaffId) });
    return {
      horizonDays: read.horizon,
      membership: e?.endDate ? { endDate: e.endDate.toISOString() } : null,
      items: read.rows.map((s) => {
        const activity = read.kinds.get(s.activityId)!;
        const booked = read.mine.has(s.id);
        const reason = !e
          ? 'eligibility-unavailable'
          : booked
            ? 'already-booked'
            : activity.kind === 'INCLUDED' && !e.includedActivityIds.includes(s.activityId)
              ? 'activity-not-included'
              : s.bookedCount >= s.capacity
                ? 'full'
                : null;
        return {
          sessionId: s.id,
          activityId: s.activityId,
          activityName: activity.name,
          kind: activity.kind,
          branchId: s.branchId,
          branchName: labels.branch(s.branchId),
          leaderName: labels.staff(s.leaderStaffId),
          localDate: s.localDate,
          startTime: s.startTime.slice(0, 5),
          endTime: s.endTime.slice(0, 5),
          startsAt: s.startsAt.toISOString(),
          free: Math.max(0, s.capacity - s.bookedCount),
          booked,
          canBook: e ? reason === null : null,
          reason,
          notice: e ? noticeFor(e, s.startsAt) : null,
        };
      }),
    };
  }

  async bookings(me: ClientSession, q: MyBookingsDto): Promise<{ items: MyBooking[]; nextCursor: string | null }> {
    const upcoming = (q.scope ?? 'upcoming') === 'upcoming';
    const limit = q.limit ?? 50;
    const after = decodeCursor(q.cursor);
    const e: Eligibility | null = upcoming ? await this.billing.eligibility(me.tenantId, me.clientId).catch(() => null) : null;
    const read = await this.transaction.run(me.tenantId, async (em) => {
      const query = em
        .createQueryBuilder(Booking, 'b')
        .innerJoinAndMapOne('b.session', Session, 's', 's.id = b.sessionId')
        .innerJoinAndMapOne('b.activity', Activity, 'a', 'a.id = s.activityId')
        .where('b.clientId = :clientId', { clientId: me.clientId });
      const live = "b.status = 'ACTIVE' AND s.status = 'SCHEDULED' AND s.startsAt > now()";
      query.andWhere(upcoming ? live : `NOT (${live})`);
      if (after) {
        query.andWhere(`(s.startsAt, b.id) ${upcoming ? '>' : '<'} (CAST(:afterAt AS timestamptz), CAST(:afterId AS uuid))`, { afterAt: after[0], afterId: after[1] });
      }
      const order = upcoming ? 'ASC' : 'DESC';
      return (await query.orderBy('s.startsAt', order).addOrderBy('b.id', order).limit(limit + 1).getMany()) as Array<Booking & { session: Session; activity: Activity }>;
    });
    const page = read.slice(0, limit);
    const labels = await this.labels.for(me.tenantId, { branchIds: page.length > 0, staffIds: page.map((b) => b.session.leaderStaffId) });
    const last = page[page.length - 1];
    return {
      items: page.map((b) => ({
        bookingId: b.id,
        status: b.status,
        sessionId: b.sessionId,
        activityName: b.activity.name,
        branchName: labels.branch(b.session.branchId),
        leaderName: labels.staff(b.session.leaderStaffId),
        localDate: b.session.localDate,
        startTime: b.session.startTime.slice(0, 5),
        endTime: b.session.endTime.slice(0, 5),
        startsAt: b.session.startsAt.toISOString(),
        sessionStatus: b.session.status,
        endedAs: b.status === 'CANCELLED_BY_CLIENT' ? 'CLIENT' : b.status === 'CANCELLED_BY_GYM' ? 'GYM' : null,
        ...(upcoming && e ? { notice: noticeFor(e, b.session.startsAt) } : {}),
      })),
      nextCursor: read.length > limit && last ? encodeCursor(last.session.startsAt.toISOString(), last.id) : null,
    };
  }
}
