import { randomUUID } from 'node:crypto';
import { addDays } from '../../src/series/recurrence';
import { localDateOf } from '../../src/sessions/local-time';
import type { RunningService } from './service';

/** A gym in Bogota with a branch, a leader and a manager token; sessions and clients on demand. */
export class Gym {
  private constructor(
    readonly service: RunningService,
    readonly tenantId: string,
    readonly branchId: string,
    readonly leaderId: string,
    readonly manager: string,
    readonly today: string,
  ) {}

  static async open(service: RunningService): Promise<Gym> {
    const tenantId = randomUUID();
    service.peers.gym(tenantId, { timezone: 'America/Bogota' });
    const branchId = service.peers.branch(tenantId);
    const leaderId = service.peers.staffMember(tenantId);
    const manager = await service.issuer.session(tenantId);
    return new Gym(service, tenantId, branchId, leaderId, manager, localDateOf(new Date(), 'America/Bogota'));
  }

  async activity(kind: 'FREE' | 'INCLUDED' = 'FREE', name = `Clase ${randomUUID().slice(0, 6)}`): Promise<string> {
    const res = await this.service.call('POST', '/api/v1/activities', this.manager, { name, kind });
    if (res.status !== 201) throw new Error(`activity: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body.activityId as string;
  }

  /** A session `inDays` from today at 10:00 local; returns its id. */
  async session(o: { activityId?: string; inDays?: number; capacity?: number; branchId?: string; startTime?: string; endTime?: string } = {}): Promise<string> {
    const res = await this.service.call('POST', '/api/v1/sessions', this.manager, {
      activityId: o.activityId ?? (await this.activity()),
      branchId: o.branchId ?? this.branchId,
      localDate: addDays(this.today, o.inDays ?? 2),
      startTime: o.startTime ?? '10:00',
      endTime: o.endTime ?? '11:00',
      leaderStaffId: this.leaderId,
      capacity: o.capacity ?? 10,
    });
    if (res.status !== 201) throw new Error(`session: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body.sessionId as string;
  }

  /** An active client with an active membership at this gym's branch. */
  member(o: { includedActivityIds?: string[]; endDate?: string; branchIds?: string[]; status?: 'ACTIVE' | 'INACTIVE' } = {}): string {
    const clientId = this.service.peers.client(this.tenantId, { status: o.status });
    this.service.peers.membership(clientId, { authorizedBranchIds: o.branchIds ?? [this.branchId], includedActivityIds: o.includedActivityIds, endDate: o.endDate });
    return clientId;
  }

  async book(clientId: string, sessionId: string) {
    return this.service.call('POST', '/api/v1/me/bookings', await this.service.issuer.clientSession(this.tenantId, clientId), { sessionId });
  }
}
