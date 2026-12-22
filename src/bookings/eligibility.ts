import { ApiError } from '../common/errors/api-error';
import type { Eligibility } from '../clients/interfaces/eligibility.interface';
import type { Notice } from './interfaces/notice.interface';

interface Target {
  branchId: string;
  activityId: string;
  activityKind: 'FREE' | 'INCLUDED';
  startsAt: Date;
}

export function assertEligible(status: string, e: Eligibility, t: Target): void {
  if (status !== 'ACTIVE') throw ApiError.unprocessable('client-inactive', 'The client is not active');
  if (!e.active) throw ApiError.unprocessable('no-active-membership', 'The client has no active membership');
  if (!e.authorizedBranchIds.includes(t.branchId)) throw ApiError.unprocessable('branch-not-authorized', "The membership does not authorize this session's branch");
  if (t.activityKind === 'INCLUDED' && !e.includedActivityIds.includes(t.activityId)) {
    throw ApiError.unprocessable('activity-not-included', "The membership's plan does not include this activity");
  }
}

export function noticeFor(e: Eligibility, startsAt: Date): Notice | null {
  return e.endDate && e.endDate < startsAt ? { type: 'membership-ends-before-session', endDate: e.endDate.toISOString() } : null;
}
