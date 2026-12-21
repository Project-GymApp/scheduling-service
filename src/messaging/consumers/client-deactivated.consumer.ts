import type { EntityManager } from 'typeorm';
import { Booking } from '../../bookings/entities/booking.entity';
import { parseAs } from '../../common/validation/parse-as';
import type { TenantTransaction } from '../../database/tenant-transaction.service';
import { Session } from '../../sessions/entities/session.entity';
import type { Broker } from '../broker.service';
import { ClientDeactivatedPayloadDto } from '../dto/client-deactivated-payload.dto';
import type { Consumed } from '../interfaces/consumed.interface';
import type { ConsumerOptions } from '../interfaces/consumer-options.interface';
import type { OutboxService } from '../outbox.service';
import { CLIENT_DEACTIVATED_QUEUE } from '../topology';
import { Consumer } from './consumer';

/**
 * `people.client.deactivated` (FR-030): the client's places in sessions not yet
 * started are cancelled by the gym and freed. No email: the gym ended the
 * relationship, not the class. A redelivery finds no active booking.
 */
async function onClientDeactivated(outbox: OutboxService, em: EntityManager, event: Consumed<ClientDeactivatedPayloadDto>): Promise<void> {
  const ended = await em
    .createQueryBuilder()
    .update(Booking)
    .set({ status: 'CANCELLED_BY_GYM', endedAt: () => 'now()', endedByType: 'SYSTEM', endedByStaffId: null })
    .where("client_id = :clientId AND status = 'ACTIVE' AND session_id IN (SELECT id FROM sessions WHERE starts_at > now())", { clientId: event.payload.clientId.toLowerCase() })
    .returning('id, session_id, client_id')
    .execute();
  const bookings = ended.raw as Array<{ id: string; session_id: string; client_id: string }>;
  if (!bookings.length) return;
  // One active booking per client and session, so one place each.
  await em
    .createQueryBuilder()
    .update(Session)
    .set({ bookedCount: () => 'booked_count - 1', updatedAt: () => 'now()' })
    .where('id IN (:...ids)', { ids: bookings.map((b) => b.session_id) })
    .execute();
  for (const b of bookings) {
    await outbox.announce(em, {
      tenantId: event.tenantId,
      eventType: 'scheduling.booking.cancelled',
      actor: { type: 'SYSTEM' },
      payload: { bookingId: b.id, sessionId: b.session_id, clientId: b.client_id, endedAs: 'GYM' },
    });
  }
}

export function clientDeactivatedConsumer(broker: Broker, db: TenantTransaction, outbox: OutboxService, options?: ConsumerOptions) {
  return new Consumer(broker, db, CLIENT_DEACTIVATED_QUEUE, (p) => parseAs(ClientDeactivatedPayloadDto, p), (em, event) => onClientDeactivated(outbox, em, event), options);
}
