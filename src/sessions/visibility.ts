import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import type { Session as StaffSession } from '../common/interfaces/session.interface';
import type { Visibility } from './interfaces/visibility.interface';

export function visibilityOf(auth: StaffSession): Visibility {
  if (auth.perms.includes('sessions.read') || auth.perms.includes('sessions.write')) return { kind: 'all' };
  if (auth.perms.includes('sessions.read.own')) return { kind: 'own', staffId: auth.staffId };
  return { kind: 'none' };
}

export function visibleOnly<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, alias: string, v: Visibility): SelectQueryBuilder<T> {
  if (v.kind === 'own') return qb.andWhere(`${alias}.leaderStaffId = :visibleLeader`, { visibleLeader: v.staffId });
  if (v.kind === 'none') return qb.andWhere('false');
  return qb;
}
