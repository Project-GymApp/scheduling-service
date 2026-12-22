import type { Channel } from 'amqplib';
import type { ConsumedQueue } from './interfaces/consumed-queue.interface';

export const SCHEDULING_EXCHANGE = 'virtue.scheduling';
export const NOTIFICATION_EXCHANGE = 'notification';
export const SEND_ROUTING_KEY = 'message.send';
export const DEAD_LETTER_EXCHANGE = 'scheduling.dlx';

export const CLIENT_DEACTIVATED_QUEUE = 'scheduling.people.client-deactivated';
export const STAFF_DEACTIVATED_QUEUE = 'scheduling.people.staff-deactivated';
export const BRANCH_DEACTIVATED_QUEUE = 'scheduling.organization.branch-deactivated';

export const CONSUMED: readonly ConsumedQueue[] = [
  { queue: CLIENT_DEACTIVATED_QUEUE, exchange: 'virtue.people', routingKey: 'people.client.deactivated' },
  { queue: STAFF_DEACTIVATED_QUEUE, exchange: 'virtue.people', routingKey: 'people.staff.deactivated' },
  { queue: BRANCH_DEACTIVATED_QUEUE, exchange: 'virtue.organization', routingKey: 'organization.branch.deactivated' },
];

export const deadLetterQueue = (queue: string) => `${queue}.dlq`;

export async function declareTopology(channel: Channel): Promise<void> {
  await channel.assertExchange(SCHEDULING_EXCHANGE, 'topic', { durable: true });
  await channel.assertExchange(NOTIFICATION_EXCHANGE, 'topic', { durable: true });
  await channel.assertExchange(DEAD_LETTER_EXCHANGE, 'direct', { durable: true });

  for (const c of CONSUMED) {
    await channel.assertExchange(c.exchange, 'topic', { durable: true });
    await channel.assertQueue(deadLetterQueue(c.queue), { durable: true });
    await channel.bindQueue(deadLetterQueue(c.queue), DEAD_LETTER_EXCHANGE, c.queue);
    await channel.assertQueue(c.queue, {
      durable: true,
      deadLetterExchange: DEAD_LETTER_EXCHANGE,
      deadLetterRoutingKey: c.queue,
    });
    await channel.bindQueue(c.queue, c.exchange, c.routingKey);
  }
}
