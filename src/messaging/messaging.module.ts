import { Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';
import { DatabaseModule } from '../database/database.module';
import { ObservabilityModule } from '../observability/observability.module';
import { Broker } from './broker.service';
import { OutboxService } from './outbox.service';
import { RelayService } from './relay.service';

/**
 * The broker connection, the outbox writer and its relay, once per process;
 * stopped before the data source closes. Consumers register with the broker
 * from the module that owns their handler; every reconnect re-attaches them.
 */
@Module({
  imports: [ObservabilityModule, DatabaseModule],
  providers: [
    {
      provide: Broker,
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => new Broker(config.get('BROKER_URL', { infer: true })),
    },
    RelayService,
    OutboxService,
  ],
  exports: [Broker, RelayService, OutboxService],
})
export class MessagingModule implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(
    private readonly broker: Broker,
    private readonly relay: RelayService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.broker.start();
    this.relay.start(this.config.get('RELAY_INTERVAL_MS', { infer: true }));
  }

  async onModuleDestroy(): Promise<void> {
    this.relay.stop();
    await this.broker.stop();
  }
}
