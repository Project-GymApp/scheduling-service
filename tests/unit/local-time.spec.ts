import { localDateOf, toInstant } from '../../src/sessions/local-time';

/** R-1004, SC-007: wall time is the truth, on every date, across clock changes. */
describe('local time', () => {
  const at = (iso: string) => new Date(iso).toISOString();

  it('Bogota has no clock change: 18:00 is 23:00Z all year', () => {
    for (const date of ['2027-01-15', '2027-04-04', '2027-07-01', '2027-09-05', '2027-12-31']) {
      expect(toInstant(date, '18:00', 'America/Bogota').toISOString()).toBe(at(`${date}T23:00:00Z`));
    }
  });

  it('Santiago: 18:00 stays 18:00 local on both sides of each change', () => {
    // Winter (UTC-4) and summer (UTC-3).
    expect(toInstant('2027-07-01', '18:00', 'America/Santiago').toISOString()).toBe(at('2027-07-01T22:00:00Z'));
    expect(toInstant('2027-01-15', '18:00', 'America/Santiago').toISOString()).toBe(at('2027-01-15T21:00:00Z'));
    for (const date of ['2027-04-02', '2027-04-03', '2027-04-04', '2027-04-05', '2027-09-03', '2027-09-04', '2027-09-05', '2027-09-06']) {
      const instant = toInstant(date, '18:00', 'America/Santiago');
      const wall = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(instant);
      expect(wall).toBe('18:00');
      expect(localDateOf(instant, 'America/Santiago')).toBe(date);
    }
  });

  it('a time in the spring-forward gap moves to the first valid minute after it', () => {
    // Santiago 2027-09-05: 00:00 becomes 01:00 (UTC-4 to UTC-3).
    const instant = toInstant('2027-09-05', '00:30', 'America/Santiago');
    expect(instant.toISOString()).toBe(at('2027-09-05T04:00:00Z'));
  });

  it('a time that happens twice at fall-back takes the first occurrence', () => {
    // Santiago 2027-04-04: 00:00 goes back to 23:00 on the 3rd (UTC-3 to UTC-4); 23:30 on the 3rd happens twice.
    expect(toInstant('2027-04-03', '23:30', 'America/Santiago').toISOString()).toBe(at('2027-04-04T02:30:00Z'));
  });

  it('reads the local date of an instant', () => {
    expect(localDateOf(new Date('2027-01-16T03:00:00Z'), 'America/Bogota')).toBe('2027-01-15');
  });
});
