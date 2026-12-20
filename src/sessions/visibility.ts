import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import type { Session as StaffSession } from '../common/interfaces/session.interface';
import type { Visibility } from './interfaces/visibility.interface';

/**
 * From the session's permissions (R-1010, FR-024): `sessions.read` or
 * `sessions.write` see the whole gym; `sessions.read.own` alone sees only the
 * sessions the caller leads; anything else sees none.
 */
export function visibilityOf(auth: StaffSession): Visibility {
  if (auth.perms.includes('sessions.read') || auth.perms.includes('sessions.write')) return { kind: 'all' };
  if (auth.perms.includes('sessions.read.own')) return { kind: 'own', staffId: auth.staffId };
  return { kind: 'none' };
}

/**
 * Narrows any query on `sessions` to what `v` may see - in the query, so a
 * session outside it is simply not found (404, never 403: FR-199a).
 */
export function visibleOnly<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, alias: string, v: Visibility): SelectQueryBuilder<T> {
  if (v.kind === 'own') return qb.andWhere(`${alias}.leaderStaffId = :visibleLeader`, { visibleLeader: v.staffId });
  if (v.kind === 'none') return qb.andWhere('false');
  return qb;
}
