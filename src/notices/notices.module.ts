import { Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientsModule } from '../clients/clients.module';
import type { AppConfig } from '../config/app-config';
import { DatabaseModule } from '../database/database.module';
import { MessagingModule } from '../messaging/messaging.module';
import { ObservabilityModule } from '../observability/observability.module';
import { NoticeWorker } from './notice.worker';

/** The cancellation-email worker, once per process in the core. */
@Module({ imports: [DatabaseModule, ObservabilityModule, ClientsModule, MessagingModule], providers: [NoticeWorker], exports: [NoticeWorker] })
export class NoticesModule implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(
    private readonly worker: NoticeWorker,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  onApplicationBootstrap(): void {
    this.worker.start(this.config.get('NOTICE_INTERVAL_MS', { infer: true }));
  }

  onModuleDestroy(): void {
    this.worker.stop();
  }
}
