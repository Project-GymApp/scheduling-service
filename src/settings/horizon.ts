import type { EntityManager } from 'typeorm';
import { SchedulingSettings } from './entities/scheduling-settings.entity';

/** A gym with no row books 7 days ahead (R-1014, Q5). */
export const DEFAULT_HORIZON_DAYS = 7;

/** The gym's booking horizon in days, read in the caller's tenant transaction. */
export async function horizonDays(em: EntityManager): Promise<number> {
  return (await em.createQueryBuilder(SchedulingSettings, 's').getOne())?.bookingHorizonDays ?? DEFAULT_HORIZON_DAYS;
}
