import { type EntityManager, In } from 'typeorm';
import { Activity } from '../activities/entities/activity.entity';
import { Session } from './entities/session.entity';
import type { Warning } from './interfaces/warning.interface';

/**
 * After a write: the other scheduled sessions of the same leader overlapping
 * `[starts_at, ends_at)` of any affected one (R-1015). Nothing is refused;
 * the answer names them so a mistake can be fixed (FR-006a).
 */
export async function leaderOverlaps(em: EntityManager, sessionIds: readonly string[]): Promise<Warning[]> {
  if (!sessionIds.length) return [];
  const rows = await em
    .createQueryBuilder(Session, 'o')
    .innerJoin(Session, 's', 's.leaderStaffId = o.leaderStaffId AND s.startsAt < o.endsAt AND s.endsAt > o.startsAt')
    .where('s.id IN (:...ids)', { ids: sessionIds })
    .andWhere('o.id NOT IN (:...ids)')
    .andWhere("s.status = 'SCHEDULED'")
    .andWhere("o.status = 'SCHEDULED'")
    .distinct(true)
    .orderBy('o.startsAt')
    .getMany();
  if (!rows.length) return [];
  const names = new Map((await em.find(Activity, { where: { id: In([...new Set(rows.map((r) => r.activityId))]) } })).map((a) => [a.id, a.name]));
  return [{
    type: 'leader-overlap',
    sessions: rows.map((o) => ({
      sessionId: o.id,
      activityName: names.get(o.activityId) ?? '',
      branchId: o.branchId,
      localDate: o.localDate,
      startTime: o.startTime.slice(0, 5),
      endTime: o.endTime.slice(0, 5),
    })),
  }];
}

/** The subset of `sessionIds` that overlap another scheduled session of their leader. */
export async function overlapping(em: EntityManager, sessionIds: readonly string[]): Promise<Set<string>> {
  if (!sessionIds.length) return new Set();
  const rows = await em
    .createQueryBuilder(Session, 's')
    .select('s.id', 'id')
    .innerJoin(Session, 'o', 'o.leaderStaffId = s.leaderStaffId AND o.id <> s.id AND o.startsAt < s.endsAt AND o.endsAt > s.startsAt')
    .where('s.id IN (:...ids)', { ids: sessionIds })
    .andWhere("s.status = 'SCHEDULED'")
    .andWhere("o.status = 'SCHEDULED'")
    .distinct(true)
    .getRawMany<{ id: string }>();
  return new Set(rows.map((r) => r.id));
}
