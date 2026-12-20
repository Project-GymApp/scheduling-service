import { Injectable } from '@nestjs/common';
import { Counter, Gauge, Registry } from 'prom-client';

/**
 * No tenant label: tenant identity is in logs, without a series per
 * gym. Labels are closed sets: event types, outcome codes.
 */
@Injectable()
export class Metrics {
  readonly registry = new Registry();

  private readonly published = new Counter({
    name: 'scheduling_events_published_total',
    help: 'Events published from the outbox',
    labelNames: ['type'] as const,
    registers: [this.registry],
  });

  private readonly bookings = new Counter({
    name: 'scheduling_bookings_total',
    help: 'Booking attempts by outcome (made, or the refusal slug)',
    labelNames: ['outcome'] as const,
    registers: [this.registry],
  });

  private readonly generated = new Counter({
    name: 'scheduling_sessions_generated_total',
    help: 'Sessions written by series, at creation and by the scheduler',
    registers: [this.registry],
  });

  private readonly behind = new Gauge({
    name: 'scheduling_series_behind',
    help: 'Active series whose sessions stop short of the window after the last scheduler pass',
    registers: [this.registry],
  });

  private readonly notices = new Counter({
    name: 'scheduling_cancellation_notices_total',
    help: 'Cancellation emails by outcome',
    labelNames: ['outcome'] as const,
    registers: [this.registry],
  });

  private readonly dependency = new Counter({
    name: 'scheduling_dependency_calls_total',
    help: 'Outbound calls by dependency and outcome',
    labelNames: ['dependency', 'outcome'] as const,
    registers: [this.registry],
  });

  event(type: string): void {
    this.published.inc({ type });
  }

  booking(outcome: string): void {
    this.bookings.inc({ outcome });
  }

  sessionsGenerated(count: number): void {
    if (count > 0) this.generated.inc(count);
  }

  seriesBehind(count: number): void {
    this.behind.set(count);
  }

  notice(outcome: 'SENT' | 'NO_ADDRESS' | 'ABANDONED' | 'RETRY'): void {
    this.notices.inc({ outcome });
  }

  call(dependency: 'people' | 'organization' | 'billing' | 'auth', outcome: 'ok' | 'refused' | 'unavailable'): void {
    this.dependency.inc({ dependency, outcome });
  }

  scrape(): Promise<string> {
    return this.registry.metrics();
  }
}
