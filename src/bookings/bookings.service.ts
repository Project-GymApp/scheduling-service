import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Activity } from '../activities/entities/activity.entity';
import { BillingClient } from '../clients/billing.client';
import { PeopleClient } from '../clients/people.client';
import { pgCode, pgConstraint } from '../common/concurrency';
import { ApiError } from '../common/errors/api-error';
import { TenantTransaction } from '../database/tenant-transaction.service';
import type { Actor } from '../messaging/interfaces/actor.interface';
import { OutboxService } from '../messaging/outbox.service';
import { Metrics } from '../observability/metrics';
import { Session } from '../sessions/entities/session.entity';
import { horizonDays } from '../settings/horizon';
import { Booking } from './entities/booking.entity';
import { assertEligible, noticeFor } from './eligibility';
import type { Booked, BookingView } from './interfaces/booking-view.interface';

type Booker = Exclude<Actor, { type: 'SYSTEM' }>;

/** Who may see the session: everyone, or only the sessions a `.own` staff member leads. */
type SessionFilter = (em: EntityManager, sessionId: string) => Promise<Session | null>;

const anySession: SessionFilter = (em, sessionId) => em.findOneBy(Session, { id: sessionId });

/**
 * Booking a place (R-1005, R-1006). C33 and C2 are asked in parallel before
 * any transaction and fail closed; the client checks run in order; then one
 * transaction takes the place with a conditional update - the row lock
 * serialises the last place, and `CHECK (booked_count <= capacity)` backs it.
 */
@Injectable()
export class BookingsService {
  constructor(
    private readonly billing: BillingClient,
    private readonly people: PeopleClient,
    private readonly transaction: TenantTransaction,
    private readonly outbox: OutboxService,
    private readonly metrics: Metrics,
  ) {}

  async book(tenantId: string, sessionId: string, clientId: string, actor: Booker, visible: SessionFilter = anySession): Promise<Booked> {
    try {
      const booked = await this.attempt(tenantId, sessionId, clientId, actor, visible);
      this.metrics.booking('made');
      return booked;
    } catch (err) {
      if (err instanceof ApiError) this.metrics.booking(err.slug);
      throw err;
    }
  }

  private async attempt(tenantId: string, sessionId: string, clientId: string, actor: Booker, visible: SessionFilter): Promise<Booked> {
    const target = await this.transaction.run(tenantId, async (em) => {
      const s = await visible(em, sessionId);
      if (!s) throw ApiError.notFound();
      const activity = await em.findOneByOrFail(Activity, { id: s.activityId });
      return { session: s, activityKind: activity.kind };
    });
    const [eligibility, status] = await Promise.all([
      this.billing.eligibility(tenantId, clientId),
      this.people.clientStatus(tenantId, clientId).catch(() => {
        throw ApiError.eligibilityUnavailable();
      }),
    ]);
    if (status === null) throw ApiError.notFound();
    const s = target.session;
    assertEligible(status, eligibility, { branchId: s.branchId, activityId: s.activityId, activityKind: target.activityKind, startsAt: s.startsAt });

    const id = randomUUID();
    try {
      return await this.transaction.run(tenantId, async (em) => {
        const horizon = await horizonDays(em);
        const taken = await em
          .createQueryBuilder()
          .update(Session)
          .set({ bookedCount: () => 'booked_count + 1', updatedAt: () => 'now()' })
          .where("id = :sessionId AND status = 'SCHEDULED' AND starts_at > now() AND starts_at < now() + make_interval(days => :horizon) AND booked_count < capacity", {
            sessionId,
            horizon,
          })
          .execute();
        if (taken.affected !== 1) throw await whyNot(em, sessionId, horizon);
        await em.insert(Booking, {
          id,
          tenantId,
          sessionId,
          clientId,
          bookedByType: actor.type,
          bookedByStaffId: actor.type === 'STAFF' ? actor.staffId : null,
        });
        await this.outbox.announce(em, { tenantId, eventType: 'scheduling.booking.made', actor, payload: { bookingId: id, sessionId, clientId } });
        const b = await em.findOneByOrFail(Booking, { id });
        return {
          booking: { bookingId: b.id, sessionId, clientId, status: b.status, bookedAt: b.bookedAt.toISOString() },
          notice: noticeFor(eligibility, s.startsAt),
        };
      });
    } catch (err) {
      if (pgCode(err) === '23505' && pgConstraint(err) === 'bookings_one_active') {
        throw ApiError.conflict('already-booked', 'The client already has a place in this session');
      }
      throw err;
    }
  }

  /**
   * The client gives up the place before the start (FR-019): kept as
   * `CANCELLED_BY_CLIENT`, the place freed, in one transaction. Already
   * cancelled is an answer, not a change. `clientId` limits it to the caller's
   * own; `visible`, for staff, to bookings on sessions they may see.
   */
  async cancel(tenantId: string, bookingId: string, actor: Booker, only: { clientId?: string; visible?: SessionFilter } = {}): Promise<BookingView> {
    return this.transaction.run(tenantId, async (em) => {
      const b = await em.findOne(Booking, { where: { id: bookingId, ...(only.clientId ? { clientId: only.clientId } : {}) }, lock: { mode: 'pessimistic_write' } });
      if (!b || (only.visible && !(await only.visible(em, b.sessionId)))) throw ApiError.notFound();
      if (b.status === 'ACTIVE') {
        const freed = await em
          .createQueryBuilder()
          .update(Session)
          .set({ bookedCount: () => 'booked_count - 1', updatedAt: () => 'now()' })
          .where('id = :sessionId AND starts_at > now()', { sessionId: b.sessionId })
          .execute();
        if (freed.affected !== 1) throw ApiError.conflict('session-started', 'The session has already started');
        await em.update(Booking, { id: b.id }, {
          status: 'CANCELLED_BY_CLIENT',
          endedAt: () => 'now()',
          endedByType: actor.type,
          endedByStaffId: actor.type === 'STAFF' ? actor.staffId : null,
        });
        await this.outbox.announce(em, {
          tenantId,
          eventType: 'scheduling.booking.cancelled',
          actor,
          payload: { bookingId: b.id, sessionId: b.sessionId, clientId: b.clientId, endedAs: 'CLIENT' },
        });
      }
      const now = await em.findOneByOrFail(Booking, { id: bookingId });
      return { bookingId: now.id, sessionId: now.sessionId, clientId: now.clientId, status: now.status, bookedAt: now.bookedAt.toISOString() };
    });
  }
}

/** No place taken: the session's own reason, in FR-015's order. */
async function whyNot(em: EntityManager, sessionId: string, horizon: number): Promise<ApiError> {
  const row = await em
    .createQueryBuilder(Session, 's')
    .select('s.status', 'status')
    .addSelect('s.startsAt <= now()', 'started')
    .addSelect('s.startsAt >= now() + make_interval(days => :horizon)', 'beyond')
    .where('s.id = :sessionId', { sessionId, horizon })
    .getRawOne<{ status: string; started: boolean; beyond: boolean }>();
  if (!row) return ApiError.notFound();
  if (row.status !== 'SCHEDULED') return ApiError.conflict('session-cancelled', 'The session was cancelled');
  if (row.started) return ApiError.conflict('session-started', 'The session has already started');
  if (row.beyond) return ApiError.conflict('outside-horizon', 'The session is beyond the booking horizon');
  return ApiError.conflict('full', 'No place left in this session');
}
