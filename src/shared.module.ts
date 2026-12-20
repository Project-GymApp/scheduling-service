import { type DynamicModule, type INestApplicationContext, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BillingClient } from './clients/billing.client';
import { OrganizationClient } from './clients/organization.client';
import { PeopleClient } from './clients/people.client';
import { TenantTransaction } from './database/tenant-transaction.service';
import { Broker } from './messaging/broker.service';
import { OutboxService } from './messaging/outbox.service';
import { Metrics } from './observability/metrics';
import { Keys } from './security/keys.service';

/** What feature modules may inject from the core. */
const SHARED = [ConfigService, Metrics, Keys, PeopleClient, OrganizationClient, BillingClient, Broker, OutboxService, TenantTransaction];

@Module({})
export class SharedModule {
  static from(core: INestApplicationContext): DynamicModule {
    return {
      module: SharedModule,
      global: true,
      providers: SHARED.map((token) => ({ provide: token, useValue: core.get(token, { strict: false }) })),
      exports: SHARED,
    };
  }
}
