import type { EntityManager } from 'typeorm';
import { parseAs } from '../../common/validation/parse-as';
import type { TenantTransaction } from '../../database/tenant-transaction.service';
import { Series } from '../../series/entities/series.entity';
import { Session } from '../../sessions/entities/session.entity';
import type { Broker } from '../broker.service';
import { StaffDeactivatedPayloadDto } from '../dto/staff-deactivated-payload.dto';
import type { Consumed } from '../interfaces/consumed.interface';
import type { ConsumerOptions } from '../interfaces/consumer-options.interface';
import { STAFF_DEACTIVATED_QUEUE } from '../topology';
import { Consumer } from './consumer';

async function onStaffDeactivated(em: EntityManager, event: Consumed<StaffDeactivatedPayloadDto>): Promise<void> {
  const staffId = event.payload.staffId.toLowerCase();
  await em.update(Series, { leaderStaffId: staffId, status: 'ACTIVE', leaderInactive: false }, { leaderInactive: true });
  await em
    .createQueryBuilder()
    .update(Session)
    .set({ leaderInactive: true })
    .where("leader_staff_id = :staffId AND status = 'SCHEDULED' AND starts_at > now() AND NOT leader_inactive", { staffId })
    .execute();
}

export function staffDeactivatedConsumer(broker: Broker, db: TenantTransaction, options?: ConsumerOptions) {
  return new Consumer(broker, db, STAFF_DEACTIVATED_QUEUE, (p) => parseAs(StaffDeactivatedPayloadDto, p), onStaffDeactivated, options);
}
