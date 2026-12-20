import amqplib, { type Channel, type ChannelModel } from 'amqplib';
import { randomUUID } from 'node:crypto';

/** Collects what this service publishes - its events by default, or Notification's requests - as any consumer would. */
export class EventListener {
  private constructor(
    private readonly connection: ChannelModel,
    private readonly channel: Channel,
    private readonly queue: string,
  ) {}

  static async open(exchange = 'virtue.scheduling', pattern = 'scheduling.#'): Promise<EventListener> {
    const connection = await amqplib.connect(process.env.TEST_AMQP_URL!);
    const channel = await connection.createChannel();
    await channel.assertExchange(exchange, 'topic', { durable: true });
    const queue = `test.scheduling.${randomUUID()}`;
    await channel.assertQueue(queue, { exclusive: true, autoDelete: true });
    await channel.bindQueue(queue, exchange, pattern);
    return new EventListener(connection, channel, queue);
  }

  /** Every message received so far, parsed. */
  async drain(): Promise<Array<{ routingKey: string; body: Record<string, unknown> & { payload: Record<string, unknown> }; expiration?: string }>> {
    const out = [];
    for (;;) {
      const msg = await this.channel.get(this.queue, { noAck: true });
      if (!msg) return out;
      out.push({ routingKey: msg.fields.routingKey, body: JSON.parse(msg.content.toString('utf8')), expiration: msg.properties.expiration as string | undefined });
    }
  }

  async close(): Promise<void> {
    await this.channel.close().catch(() => undefined);
    await this.connection.close().catch(() => undefined);
  }
}
