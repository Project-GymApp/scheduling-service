import { Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { TenantTransaction } from '../database/tenant-transaction.service';

@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    private readonly indicator: HealthIndicatorService,
    private readonly transaction: TenantTransaction,
  ) {}

  async isHealthy(key: string) {
    const check = this.indicator.check(key);
    try {
      await this.transaction.system((em) => em.query('SELECT 1'));
      return check.up();
    } catch {
      return check.down();
    }
  }
}
