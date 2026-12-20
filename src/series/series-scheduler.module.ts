import { Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';
import { DatabaseModule } from '../database/database.module';
import { ObservabilityModule } from '../observability/observability.module';
import { SeriesScheduler } from './series.scheduler';

/** The scheduler, once per process in the core: never in a listener. */
@Module({ imports: [DatabaseModule, ObservabilityModule], providers: [SeriesScheduler], exports: [SeriesScheduler] })
export class SeriesSchedulerModule implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(
    private readonly scheduler: SeriesScheduler,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  onApplicationBootstrap(): void {
    this.scheduler.start(this.config.get('SCHEDULER_INTERVAL_MS', { infer: true }));
  }

  onModuleDestroy(): void {
    this.scheduler.stop();
  }
}
