import type { Recurrence } from './interfaces/recurrence.interface';

export function occurrences(r: Recurrence, from: string, to: string): string[] {
  const lo = Math.max(day(from), day(r.firstDate));
  const hi = Math.min(day(to), r.lastDate ? day(r.lastDate) : Infinity);
  if (lo > hi) return [];
  const rule = r.rule;
  const out: number[] = [];

  if (rule.kind === 'WEEKLY') {
    const first = day(r.firstDate);
    const weekStart = first - (isoWeekday(first) - 1);
    for (let d = lo; d <= hi; d++) {
      const week = Math.floor((d - weekStart) / 7);
      if (week % rule.interval === 0 && rule.weekdays.includes(isoWeekday(d))) out.push(d);
    }
  } else {
    const [fy, fm] = r.firstDate.split('-').map(Number);
    const firstMonth = fy * 12 + fm - 1;
    const [ty, tm] = date(hi).split('-').map(Number);
    for (let mi = firstMonth; mi <= ty * 12 + tm - 1; mi += rule.interval) {
      const y = Math.floor(mi / 12);
      const m = mi % 12;
      const firstOfMonth = Date.UTC(y, m, 1) / 86_400_000;
      const length = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      let d: number | undefined;
      if (rule.kind === 'MONTHLY_DAY') {
        if (rule.monthDay <= length) d = firstOfMonth + rule.monthDay - 1;
      } else if (rule.ordinal === -1) {
        const last = firstOfMonth + length - 1;
        d = last - ((isoWeekday(last) - rule.weekday + 7) % 7);
      } else {
        d = firstOfMonth + ((rule.weekday - isoWeekday(firstOfMonth) + 7) % 7) + 7 * (rule.ordinal - 1);
      }
      if (d !== undefined && d >= lo && d <= hi) out.push(d);
    }
  }
  return out.map(date);
}

export function day(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

export function date(days: number): string {
  return new Date(days * 86_400_000).toISOString().slice(0, 10);
}

export function addDays(isoDate: string, days: number): string {
  return date(day(isoDate) + days);
}

function isoWeekday(days: number): number {
  return ((new Date(days * 86_400_000).getUTCDay() + 6) % 7) + 1;
}
