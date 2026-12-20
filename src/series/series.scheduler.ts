import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { Logger, errorCode } from '../observability/logging';
import { Metrics } from '../observability/metrics';
import { localDateOf } from '../sessions/local-time';
import { Series } from './entities/series.entity';
import { generate } from './generate';
import { addDays } from './recurrence';

/** Series still short of the window: today in their own timezone plus the window days. */
const SHORT = `s.status = 'ACTIVE'
  AND s.generated_through < (now() AT TIME ZONE s.timezone)::date + CAST(:days AS int)
  AND (s.last_date IS NULL OR s.generated_through < s.last_date)`;

/**
 * Keeps every active series' sessions written `SESSION_WINDOW_DAYS` ahead
 * (R-1002). Finds them across gyms through `platform()` (SELECT on `series`
 * only, R-1018), then extends each in its own gym's transaction with the row
 * locked. `UNIQUE (series_id, local_date)` makes a repeat - or a second
 * instance - write nothing.
 */
@Injectable()
export class SeriesScheduler {
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly log = new Logger('series-scheduler');

  constructor(
    private readonly transaction: TenantTransaction,
    private readonly metrics: Metrics,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  start(intervalMs: number): void {
    void this.tick();
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const days = this.config.get('SESSION_WINDOW_DAYS', { infer: true });
      const due = await this.transaction.platform((em) =>
        em.createQueryBuilder(Series, 's').select(['s.id', 's.tenantId']).where(SHORT, { days }).getMany(),
      );
      for (const s of due) {
        try {
          await this.extend(s.tenantId, s.id, days);
        } catch (err) {
          this.log.warn('series not extended', { tenantId: s.tenantId, detail: errorCode(err) });
        }
      }
      const behind = await this.transaction.platform((em) => em.createQueryBuilder(Series, 's').where(SHORT, { days }).getCount());
      this.metrics.seriesBehind(behind);
    } catch (err) {
      this.log.warn('scheduler pass failed', { detail: errorCode(err) });
    } finally {
      this.running = false;
    }
  }

  private async extend(tenantId: string, seriesId: string, days: number): Promise<void> {
    const written = await this.transaction.run(tenantId, async (em) => {
      const s = await em.findOne(Series, { where: { id: seriesId }, lock: { mode: 'pessimistic_write' } });
      if (!s || s.status !== 'ACTIVE') return 0;
      const today = localDateOf(new Date(), s.timezone);
      const next = addDays(s.generatedThrough, 1);
      return (await generate(em, s, next > today ? next : today, addDays(today, days))).length;
    });
    this.metrics.sessionsGenerated(written);
  }
}
