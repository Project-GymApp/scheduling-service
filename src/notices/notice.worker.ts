import { Injectable } from '@nestjs/common';
import { Activity } from '../activities/entities/activity.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { OrganizationClient } from '../clients/organization.client';
import { PeopleClient } from '../clients/people.client';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { Broker } from '../messaging/broker.service';
import { NOTIFICATION_EXCHANGE, SEND_ROUTING_KEY } from '../messaging/topology';
import { outboundTraceparent } from '../observability/correlation';
import { Logger, errorCode } from '../observability/logging';
import { Metrics } from '../observability/metrics';
import { Session } from '../sessions/entities/session.entity';
import { CancellationNotice } from './entities/cancellation-notice.entity';

const BATCH = 50;
const MAX_ATTEMPTS = 10;
const LEASE_MS = 120_000;
const DAY_MS = 86_400_000;

/** What one email needs from this database: ids and labels, never an address. */
interface Due {
  id: string;
  tenantId: string;
  clientId: string;
  branchId: string;
  activityName: string;
  localDate: string;
  startTime: string;
  startsAt: Date;
  attempts: number;
}

/**
 * Sends the cancellation emails (R-1012). Each due notice is claimed in its
 * gym's transaction (a lease on `next_attempt_at`, `SKIP LOCKED`); People (C35)
 * and Organization (C18, C23) are asked outside any transaction; the request
 * goes to Notification and the row is marked `SENT` once the broker confirms.
 * The address lives only in memory between C35 and the publish.
 */
@Injectable()
export class NoticeWorker {
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly log = new Logger('notices');

  constructor(
    private readonly transaction: TenantTransaction,
    private readonly people: PeopleClient,
    private readonly organization: OrganizationClient,
    private readonly broker: Broker,
    private readonly metrics: Metrics,
  ) {}

  start(intervalMs: number): void {
    this.timer = setInterval(() => void this.drain(), intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  /** One pass. Never throws. */
  async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const due = await this.transaction.platform((em) =>
        em
          .createQueryBuilder(CancellationNotice, 'n')
          .select(['n.id', 'n.tenantId'])
          .where("n.status = 'PENDING' AND n.nextAttemptAt <= now()")
          .orderBy('n.nextAttemptAt')
          .limit(BATCH)
          .getMany(),
      );
      for (const n of due) await this.handle(n.tenantId, n.id);
    } catch (err) {
      this.log.warn('notice pass failed', { detail: errorCode(err) });
    } finally {
      this.running = false;
    }
  }

  private async handle(tenantId: string, noticeId: string): Promise<void> {
    const due = await this.claim(tenantId, noticeId);
    if (!due) return;
    const left = due.startsAt.getTime() - Date.now();
    if (left <= 0) return this.finish(due, 'ABANDONED');
    let to: string | null;
    let variables: Record<string, string>;
    try {
      const [address, gymName, branches] = await Promise.all([
        this.people.clientAddress(tenantId, due.clientId),
        this.organization.gymName(tenantId),
        this.organization.branchNames(tenantId),
      ]);
      to = address?.email ?? null;
      const branchName = branches.get(due.branchId);
      if (to && (!gymName || !branchName)) throw new Error('names unavailable');
      variables = {
        gymName: gymName ?? '',
        clientDisplayName: address?.displayName ?? '',
        activityName: due.activityName,
        branchName: branchName ?? '',
        localDate: due.localDate,
        startTime: due.startTime,
      };
      if (!to) return this.finish(due, 'NO_ADDRESS');
      await this.broker.publish(
        NOTIFICATION_EXCHANGE,
        SEND_ROUTING_KEY,
        {
          eventId: due.id,
          eventType: 'notification.message.send',
          eventVersion: 1,
          tenantId,
          occurredAt: new Date().toISOString(),
          actorType: 'SYSTEM',
          actorStaffId: null,
          traceparent: outboundTraceparent(),
          payload: { type: 'SESSION_CANCELLED', to, variables },
        },
        { messageId: due.id, expiration: String(Math.ceil(Math.min(left, DAY_MS))) },
      );
    } catch {
      return this.retry(due);
    }
    return this.finish(due, 'SENT');
  }

  /** Takes the notice for a while, so another pass skips it; `null` when it is not due or taken. */
  private claim(tenantId: string, noticeId: string): Promise<Due | null> {
    return this.transaction.run(tenantId, async (em) => {
      const n = await em
        .createQueryBuilder(CancellationNotice, 'n')
        .where("n.id = :noticeId AND n.status = 'PENDING' AND n.nextAttemptAt <= now()", { noticeId })
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .getOne();
      if (!n) return null;
      await em.update(CancellationNotice, { id: n.id }, { nextAttemptAt: () => `now() + interval '${LEASE_MS} milliseconds'`, updatedAt: () => 'now()' });
      const b = await em.findOneByOrFail(Booking, { id: n.bookingId });
      const s = await em.findOneByOrFail(Session, { id: b.sessionId });
      const a = await em.findOneByOrFail(Activity, { id: s.activityId });
      return {
        id: n.id,
        tenantId,
        clientId: b.clientId,
        branchId: s.branchId,
        activityName: a.name,
        localDate: s.localDate,
        startTime: s.startTime.slice(0, 5),
        startsAt: s.startsAt,
        attempts: n.attempts,
      };
    });
  }

  private async finish(due: Due, status: 'SENT' | 'NO_ADDRESS' | 'ABANDONED'): Promise<void> {
    await this.transaction.run(due.tenantId, (em) => em.update(CancellationNotice, { id: due.id }, { status, attempts: () => 'attempts + 1', updatedAt: () => 'now()' }));
    this.metrics.notice(status);
  }

  /** Backoff: 1, 2, 4 ... minutes; abandoned after ten attempts. */
  private async retry(due: Due): Promise<void> {
    if (due.attempts + 1 >= MAX_ATTEMPTS) return this.finish(due, 'ABANDONED');
    const delayMs = 60_000 * 2 ** due.attempts;
    await this.transaction.run(due.tenantId, (em) =>
      em.update(CancellationNotice, { id: due.id }, { attempts: () => 'attempts + 1', nextAttemptAt: () => `now() + interval '${delayMs} milliseconds'`, updatedAt: () => 'now()' }),
    );
    this.metrics.notice('RETRY');
  }
}
