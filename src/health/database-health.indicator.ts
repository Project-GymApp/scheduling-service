import { Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { TenantTransaction } from '../database/tenant-transaction.service';

/**
 * Ready when this service's own database answers. People, Organization,
 * Billing and the broker are not part of readiness: the timetable reads
 * without them. A failure carries no detail.
 */
@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    private readonly indicator: HealthIndicatorService,
    private readonly transaction: TenantTransaction,
  ) {}

  async isHealthy(key: string) {
    const check = this.indicator.check(key);
    try {
      // Raw SQL: the cheapest question readiness can ask.
      await this.transaction.system((em) => em.query('SELECT 1'));
      return check.up();
    } catch {
      return check.down();
    }
  }
}
