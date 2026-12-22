import type { EntityManager } from 'typeorm';
import { SchedulingSettings } from './entities/scheduling-settings.entity';

export const DEFAULT_HORIZON_DAYS = 7;

export async function horizonDays(em: EntityManager): Promise<number> {
  return (await em.createQueryBuilder(SchedulingSettings, 's').getOne())?.bookingHorizonDays ?? DEFAULT_HORIZON_DAYS;
}
