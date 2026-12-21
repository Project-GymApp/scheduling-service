import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { Session } from '../sessions/entities/session.entity';
import { toInstant } from '../sessions/local-time';
import { Series } from './entities/series.entity';
import { occurrences } from './recurrence';
import { ruleFrom } from './rules';

/**
 * Writes the series' sessions on its dates from `from` through `through`
 * (inclusive), in its own timezone, and moves `generated_through` forward.
 * Idempotent: a date that already has this series' session is skipped by
 * `UNIQUE (series_id, series_date)`, edited, moved or cancelled as it may be. Returns the ids written (R-1002).
 */
export async function generate(em: EntityManager, s: Series, from: string, through: string): Promise<string[]> {
  const dates = occurrences({ rule: ruleFrom(s), firstDate: s.firstDate, lastDate: s.lastDate }, from, through);
  let ids: string[] = [];
  if (dates.length) {
    const result = await em
      .createQueryBuilder()
      .insert()
      .into(Session)
      .values(dates.map((localDate) => ({
        id: randomUUID(),
        tenantId: s.tenantId,
        activityId: s.activityId,
        branchId: s.branchId,
        seriesId: s.id,
        seriesDate: localDate,
        localDate,
        startTime: s.startTime,
        endTime: s.endTime,
        startsAt: toInstant(localDate, s.startTime, s.timezone),
        endsAt: toInstant(localDate, s.endTime, s.timezone),
        leaderStaffId: s.leaderStaffId,
        leaderInactive: s.leaderInactive,
        capacity: s.capacity,
      })))
      .orIgnore()
      .returning('id')
      .execute();
    ids = (result.raw as Array<{ id: string }>).map((r) => r.id);
  }
  if (through > s.generatedThrough) await em.update(Series, { id: s.id }, { generatedThrough: through });
  return ids;
}
