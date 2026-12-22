import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ApiError } from '../common/errors/api-error';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { SchedulingSettings } from './entities/scheduling-settings.entity';
import { DEFAULT_HORIZON_DAYS } from './horizon';
import type { SettingsView } from './interfaces/settings-view.interface';

@Injectable()
export class SettingsService {
  constructor(private readonly transaction: TenantTransaction) {}

  get(tenantId: string): Promise<SettingsView> {
    return this.transaction.run(tenantId, read);
  }

  put(tenantId: string, version: number, bookingHorizonDays: number): Promise<SettingsView> {
    return this.transaction.run(tenantId, async (em) => {
      const written =
        version === 0
          ? await em.createQueryBuilder().insert().into(SchedulingSettings).values({ tenantId, bookingHorizonDays }).orIgnore().returning('tenant_id').execute()
          : await em
              .createQueryBuilder()
              .update(SchedulingSettings)
              .set({ bookingHorizonDays, version: () => 'version + 1', updatedAt: () => 'now()' })
              .where('tenant_id = :tenantId AND version = :version', { tenantId, version })
              .returning('tenant_id')
              .execute();
      if ((written.raw as unknown[]).length !== 1) throw ApiError.preconditionFailed();
      return read(em);
    });
  }
}

async function read(em: EntityManager): Promise<SettingsView> {
  const row = await em.createQueryBuilder(SchedulingSettings, 's').getOne();
  return { bookingHorizonDays: row?.bookingHorizonDays ?? DEFAULT_HORIZON_DAYS, version: row?.version ?? 0 };
}
