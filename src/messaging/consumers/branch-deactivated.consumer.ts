import { parseAs } from '../../common/validation/parse-as';
import type { TenantTransaction } from '../../database/tenant-transaction.service';
import { stopScheduling } from '../../series/stop';
import type { Broker } from '../broker.service';
import { BranchDeactivatedPayloadDto } from '../dto/branch-deactivated-payload.dto';
import type { ConsumerOptions } from '../interfaces/consumer-options.interface';
import type { OutboxService } from '../outbox.service';
import { BRANCH_DEACTIVATED_QUEUE } from '../topology';
import { Consumer } from './consumer';

/**
 * `organization.branch.deactivated` (FR-013, FR-030): its series end today and
 * its sessions ahead are cancelled, each booked client emailed. A redelivery
 * finds nothing open.
 */
export function branchDeactivatedConsumer(broker: Broker, db: TenantTransaction, outbox: OutboxService, options?: ConsumerOptions) {
  return new Consumer(
    broker,
    db,
    BRANCH_DEACTIVATED_QUEUE,
    (p) => parseAs(BranchDeactivatedPayloadDto, p),
    async (em, event) => {
      await stopScheduling(em, outbox, event.tenantId, { branchId: event.payload.branchId.toLowerCase() }, { type: 'SYSTEM' });
    },
    options,
  );
}
