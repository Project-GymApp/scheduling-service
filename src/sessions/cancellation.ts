import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { Booking } from '../bookings/entities/booking.entity';
import type { OutboxService } from '../messaging/outbox.service';
import type { Actor } from '../messaging/interfaces/actor.interface';
import { CancellationNotice } from '../notices/entities/cancellation-notice.entity';
import { Session } from './entities/session.entity';

/** Who cancels a session: a staff member, or the service on an event (never a client). */
type Canceller = Exclude<Actor, { type: 'CLIENT' }>;

/**
 * Cancels the given sessions that are still scheduled (FR-012, FR-013), in the
 * caller's transaction: who and when on the session, its active bookings
 * become `CANCELLED_BY_GYM` (kept, places freed), and one notice row per
 * booking when the session has not started yet (R-1012). A session already
 * cancelled is left alone, so a repeat changes nothing. Returns the ids cancelled.
 */
export async function cancelSessions(em: EntityManager, outbox: OutboxService, tenantId: string, sessionIds: readonly string[], actor: Canceller): Promise<string[]> {
  if (!sessionIds.length) return [];
  const staffId = actor.type === 'STAFF' ? actor.staffId : null;
  const cancelled = await em
    .createQueryBuilder()
    .update(Session)
    .set({ status: 'CANCELLED', bookedCount: 0, cancelledAt: () => 'now()', cancelledByType: actor.type, cancelledByStaffId: staffId, version: () => 'version + 1', updatedAt: () => 'now()' })
    .where("id IN (:...ids) AND status = 'SCHEDULED'", { ids: sessionIds })
    .returning('id, series_id, activity_id, branch_id, local_date::text AS local_date, start_time, starts_at')
    .execute();
  const sessions = cancelled.raw as Array<{ id: string; series_id: string | null; activity_id: string; branch_id: string; local_date: string; start_time: string; starts_at: Date }>;
  if (!sessions.length) return [];

  const ended = await em
    .createQueryBuilder()
    .update(Booking)
    .set({ status: 'CANCELLED_BY_GYM', endedAt: () => 'now()', endedByType: actor.type, endedByStaffId: staffId })
    .where("session_id IN (:...ids) AND status = 'ACTIVE'", { ids: sessions.map((s) => s.id) })
    .returning('id, session_id, client_id')
    .execute();
  const bookings = ended.raw as Array<{ id: string; session_id: string; client_id: string }>;

  const now = Date.now();
  const upcoming = new Set(sessions.filter((s) => new Date(s.starts_at).getTime() > now).map((s) => s.id));
  const notices = bookings.filter((b) => upcoming.has(b.session_id));
  if (notices.length) {
    await em.insert(CancellationNotice, notices.map((b) => ({ id: randomUUID(), tenantId, bookingId: b.id })));
  }

  for (const s of sessions) {
    await outbox.announce(em, {
      tenantId,
      eventType: 'scheduling.session.cancelled',
      actor,
      payload: {
        sessionId: s.id,
        seriesId: s.series_id,
        activityId: s.activity_id,
        branchId: s.branch_id,
        localDate: s.local_date,
        startTime: String(s.start_time).slice(0, 5),
        cancelledBookings: bookings.filter((b) => b.session_id === s.id).length,
      },
    });
  }
  for (const b of bookings) {
    await outbox.announce(em, {
      tenantId,
      eventType: 'scheduling.booking.cancelled',
      actor,
      payload: { bookingId: b.id, sessionId: b.session_id, clientId: b.client_id, endedAs: 'GYM' },
    });
  }
  return sessions.map((s) => s.id);
}
