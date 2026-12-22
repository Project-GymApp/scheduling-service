import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Outbox } from './entities/outbox.entity';
import { outboundTraceparent } from '../observability/correlation';
import type { Announcement } from './interfaces/announcement.interface';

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
      actorStaffId: a.actor.type === 'STAFF' ? a.actor.staffId : null,
      traceparent: outboundTraceparent(),
      payload: a.payload,
    };
    await em.insert(Outbox, { id: eventId, tenantId: a.tenantId, eventType: a.eventType, payload: envelope, occurredAt });
    return eventId;
  }
}
