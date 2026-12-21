import { Inject, Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';
import { DatabaseModule } from '../database/database.module';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { ObservabilityModule } from '../observability/observability.module';
import { Broker } from './broker.service';
import { branchDeactivatedConsumer } from './consumers/branch-deactivated.consumer';
import { clientDeactivatedConsumer } from './consumers/client-deactivated.consumer';
import { staffDeactivatedConsumer } from './consumers/staff-deactivated.consumer';
import { OutboxService } from './outbox.service';
import { RelayService } from './relay.service';

/**
 * The broker connection, the outbox writer and its relay, and People's and
 * Organization's notices this service acts on (R-1013), once per process;
 * stopped before the data source closes. Every reconnect re-attaches the consumers.
 */
export const CONSUMERS = Symbol('CONSUMERS');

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
    {
      provide: CONSUMERS,
      inject: [Broker, TenantTransaction, OutboxService],
      useFactory: (broker: Broker, db: TenantTransaction, outbox: OutboxService) => [
        clientDeactivatedConsumer(broker, db, outbox),
        staffDeactivatedConsumer(broker, db),
        branchDeactivatedConsumer(broker, db, outbox),
      ],
    },
  ],
  exports: [Broker, RelayService, OutboxService],
})
export class MessagingModule implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(
    private readonly broker: Broker,
    private readonly relay: RelayService,
    @Inject(CONSUMERS) private readonly consumers: ReadonlyArray<{ start(): Promise<void> }>,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.broker.start();
    for (const c of this.consumers) await c.start();
    this.relay.start(this.config.get('RELAY_INTERVAL_MS', { infer: true }));
  }

  async onModuleDestroy(): Promise<void> {
    this.relay.stop();
    await this.broker.stop();
  }
}
