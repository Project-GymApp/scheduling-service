import { Injectable } from '@nestjs/common';
import { OrganizationClient } from '../clients/organization.client';
import { PeopleClient } from '../clients/people.client';
import type { Session as StaffSession } from '../common/interfaces/session.interface';
import type { WriteContext } from './interfaces/write-context.interface';

/**
 * Before any session or series write, outside the transaction and in
 * parallel (R-1007): the branch is active (C5), the leader is an active staff
 * member (C4), and the gym's timezone (C6). `422 branch-not-active`,
 * `422 leader-not-active`, or `503 dependency-unavailable` - and nothing written.
 */
@Injectable()
export class WriteChecksService {
  constructor(
    private readonly organization: OrganizationClient,
    private readonly people: PeopleClient,
  ) {}

  async check(auth: StaffSession, w: { branchId?: string; leaderStaffId?: string }): Promise<WriteContext> {
    const [, , timezone] = await Promise.all([
      w.branchId ? this.organization.activeBranch(w.branchId, auth.token) : undefined,
      w.leaderStaffId ? this.people.activeLeader(auth.tenantId, w.leaderStaffId) : undefined,
      this.organization.timezone(auth.token),
    ]);
    return { timezone };
  }
}
