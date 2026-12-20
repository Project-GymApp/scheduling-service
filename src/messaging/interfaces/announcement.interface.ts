import type { Actor } from './actor.interface';
import type { SchedulingEvent } from './scheduling-event.interface';

export interface Announcement {
  readonly tenantId: string;
  readonly eventType: SchedulingEvent;
  readonly actor: Actor;
  readonly payload: Record<string, unknown>;
}
