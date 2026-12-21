import type { EntityManager } from 'typeorm';
import type { Actor } from '../messaging/interfaces/actor.interface';
import type { OutboxService } from '../messaging/outbox.service';
import { cancelSessions } from '../sessions/cancellation';
import { Session } from '../sessions/entities/session.entity';
import { Series } from './entities/series.entity';

const TODAY = '(now() AT TIME ZONE timezone)::date';

/**
 * Stops everything ahead for an archived activity or a closed branch, in the
 * caller's transaction: its open series end today (one not begun, on its first
 * date) and its sessions not yet started are cancelled with their emails.
 * A repeat finds nothing open and changes nothing. Returns the sessions cancelled.
 */
export async function stopScheduling(
  em: EntityManager,
  outbox: OutboxService,
  tenantId: string,
  of: { activityId: string } | { branchId: string },
  actor: Exclude<Actor, { type: 'CLIENT' }>,
): Promise<string[]> {
  const [column, property, id] = 'activityId' in of ? ['activity_id', 'activityId', of.activityId] : ['branch_id', 'branchId', of.branchId];
  const ended = await em
    .createQueryBuilder()
    .update(Series)
    .set({
      status: 'ENDED',
      lastDate: () => `GREATEST(first_date, LEAST(last_date, ${TODAY}))`,
      version: () => 'version + 1',
      updatedAt: () => 'now()',
    })
    .where(`${column} = :id AND (status = 'ACTIVE' OR last_date > GREATEST(first_date, ${TODAY}))`, { id })
    .returning('id, last_date::text AS last_date')
    .execute();
  for (const s of ended.raw as Array<{ id: string; last_date: string }>) {
    await outbox.announce(em, { tenantId, eventType: 'scheduling.series.ended', actor, payload: { seriesId: s.id, lastDate: s.last_date } });
  }
  const ahead = await em
    .createQueryBuilder(Session, 's')
    .select('s.id', 'id')
    .where(`s.${property} = :id AND s.status = 'SCHEDULED' AND s.startsAt > now()`, { id })
    .getRawMany<{ id: string }>();
  return cancelSessions(em, outbox, tenantId, ahead.map((s) => s.id), actor);
}
