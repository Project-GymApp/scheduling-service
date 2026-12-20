import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Outbox } from './entities/outbox.entity';
import { outboundTraceparent } from '../observability/correlation';
import type { Announcement } from './interfaces/announcement.interface';

/**
 * Writes an event into `outbox` inside the caller's transaction, so it exists
 * exactly when the change does. The row holds the platform's whole event
 * envelope; absent values are JSON null, never "".
 */
@Injectable()
export class OutboxService {
  async announce(em: EntityManager, a: Announcement): Promise<string> {
    const eventId = randomUUID();
    const occurredAt = new Date();
    const envelope = {
      eventId,
      eventType: a.eventType,
      eventVersion: 1,
      tenantId: a.tenantId,
      occurredAt: occurredAt.toISOString(),
      actorType: a.actor.type,
      // A client actor is the record's subject: its id is in the payload, never here (013 R-915).
      actorStaffId: a.actor.type === 'STAFF' ? a.actor.staffId : null,
      traceparent: outboundTraceparent(),
      payload: a.payload,
    };
    await em.insert(Outbox, { id: eventId, tenantId: a.tenantId, eventType: a.eventType, payload: envelope, occurredAt });
    return eventId;
  }
}
