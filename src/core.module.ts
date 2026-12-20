import { type DynamicModule, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ClientsModule } from './clients/clients.module';
import { loadConfig } from './config/app-config';
import { DatabaseModule } from './database/database.module';
import { MessagingModule } from './messaging/messaging.module';
import { ObservabilityModule } from './observability/observability.module';
import { NoticesModule } from './notices/notices.module';
import { Keys } from './security/keys.service';
import { SeriesSchedulerModule } from './series/series-scheduler.module';

/**
 * Everything the two listeners share, built once: the
 * configuration, the data source, Auth's key set, the peer clients, the broker,
 * the relay and the metrics registry. Configuration is
 * validated from `env` alone and never written back into process.env.
 */
@Module({})
export class CoreModule {
  static forRoot(env: NodeJS.ProcessEnv = process.env): DynamicModule {
    return {
      module: CoreModule,
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, skipProcessEnv: true, load: [() => ({ ...loadConfig(env) })] }),
        ObservabilityModule,
        DatabaseModule,
        ClientsModule,
        MessagingModule,
        SeriesSchedulerModule,
        NoticesModule,
      ],
      providers: [Keys],
      exports: [Keys],
    };
  }
}
