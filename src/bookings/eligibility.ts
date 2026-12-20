import { ApiError } from '../common/errors/api-error';
import type { Eligibility } from '../clients/interfaces/eligibility.interface';
import type { Notice } from './interfaces/notice.interface';

/** What the eligibility checks need of the session. */
interface Target {
  branchId: string;
  activityId: string;
  activityKind: 'FREE' | 'INCLUDED';
  startsAt: Date;
}

/**
 * FR-015's client checks in R-1006's order; the first failure is the answer,
 * `422` naming it. The session's own state is checked after, by the booking.
 */
export function assertEligible(status: string, e: Eligibility, t: Target): void {
  if (status !== 'ACTIVE') throw ApiError.unprocessable('client-inactive', 'The client is not active');
  if (!e.active) throw ApiError.unprocessable('no-active-membership', 'The client has no active membership');
  if (!e.authorizedBranchIds.includes(t.branchId)) throw ApiError.unprocessable('branch-not-authorized', "The membership does not authorize this session's branch");
  if (t.activityKind === 'INCLUDED' && !e.includedActivityIds.includes(t.activityId)) {
    throw ApiError.unprocessable('activity-not-included', "The membership's plan does not include this activity");
  }
}

/** The renewal reminder when the membership ends before the session starts (FR-016a). */
export function noticeFor(e: Eligibility, startsAt: Date): Notice | null {
  return e.endDate && e.endDate < startsAt ? { type: 'membership-ends-before-session', endDate: e.endDate.toISOString() } : null;
}
