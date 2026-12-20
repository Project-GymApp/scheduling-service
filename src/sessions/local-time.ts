/**
 * Wall clock to instant, in the gym's timezone (R-1004). A session keeps its
 * local date and times; its instants are derived from them on its own date,
 * so 18:00 stays 18:00 across a clock change (SC-007).
 *
 * - A time inside a spring-forward gap moves to the first valid minute after it.
 * - A time that happens twice at fall-back takes the first occurrence.
 */
const MINUTE = 60_000;
const HALF_DAY = 12 * 60 * MINUTE;

/** `localDate` `YYYY-MM-DD`, `localTime` `HH:MM` or `HH:MM:SS`. */
export function toInstant(localDate: string, localTime: string, timeZone: string): Date {
  const [y, mo, d] = localDate.split('-').map(Number);
  const [h, mi] = localTime.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  // At most one transition within 12 hours either side: the offsets before and after it.
  const before = offsetMs(wall - HALF_DAY, timeZone);
  const after = offsetMs(wall + HALF_DAY, timeZone);
  const valid = [wall - before, wall - after].filter((t) => wallClock(t, timeZone) === wall).sort((a, b) => a - b);
  if (valid.length) return new Date(valid[0]);
  // In the gap: the transition instant, found to the minute between the two readings.
  let lo = Math.min(wall - before, wall - after);
  let hi = Math.max(wall - before, wall - after);
  while (hi - lo > MINUTE) {
    const mid = lo + Math.floor((hi - lo) / 2 / MINUTE) * MINUTE;
    if (offsetMs(mid, timeZone) === before) lo = mid;
    else hi = mid;
  }
  return new Date(hi);
}

/** The calendar date `YYYY-MM-DD` at `instant` in `timeZone`. */
export function localDateOf(instant: Date, timeZone: string): string {
  return new Date(wallClock(instant.getTime(), timeZone)).toISOString().slice(0, 10);
}

/** `instant` read on the zone's wall clock, expressed as if that wall time were UTC. */
function wallClock(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(instant));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
}

function offsetMs(instant: number, timeZone: string): number {
  return wallClock(instant, timeZone) - Math.floor(instant / 1000) * 1000;
}
