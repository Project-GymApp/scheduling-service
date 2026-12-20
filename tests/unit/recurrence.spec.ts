import { occurrences } from '../../src/series/recurrence';
import type { Rule } from '../../src/series/interfaces/recurrence.interface';

/** R-1003, US1-1 to US1-3: table tests on calendar dates. */
const run = (rule: Rule, firstDate: string, from: string, to: string, lastDate: string | null = null) =>
  occurrences({ rule, firstDate, lastDate }, from, to);

describe('recurrence', () => {
  describe('weekly', () => {
    it('Monday, Wednesday, Friday every week', () => {
      // 2027-01-04 is a Monday.
      expect(run({ kind: 'WEEKLY', interval: 1, weekdays: [1, 3, 5] }, '2027-01-04', '2027-01-04', '2027-01-17')).toEqual([
        '2027-01-04', '2027-01-06', '2027-01-08', '2027-01-11', '2027-01-13', '2027-01-15',
      ]);
    });

    it('every second week counts from the ISO week of the first date, not the first date', () => {
      // First date a Thursday: its week (from Monday 2027-01-04) is week 0; Tuesdays of weeks 0, 2, 4.
      expect(run({ kind: 'WEEKLY', interval: 2, weekdays: [2, 4] }, '2027-01-07', '2027-01-01', '2027-02-07')).toEqual([
        '2027-01-07', '2027-01-19', '2027-01-21', '2027-02-02', '2027-02-04',
      ]);
    });

    it('crosses a year with the interval intact', () => {
      expect(run({ kind: 'WEEKLY', interval: 2, weekdays: [7] }, '2026-12-13', '2026-12-01', '2027-01-31')).toEqual([
        '2026-12-13', '2026-12-27', '2027-01-10', '2027-01-24',
      ]);
    });

    it('never before the first date nor after the last', () => {
      expect(run({ kind: 'WEEKLY', interval: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] }, '2027-03-10', '2027-03-01', '2027-03-31', '2027-03-12')).toEqual([
        '2027-03-10', '2027-03-11', '2027-03-12',
      ]);
    });
  });

  describe('monthly by day', () => {
    it('day 31 skips the months without one', () => {
      expect(run({ kind: 'MONTHLY_DAY', interval: 1, monthDay: 31 }, '2027-01-01', '2027-01-01', '2027-08-31')).toEqual([
        '2027-01-31', '2027-03-31', '2027-05-31', '2027-07-31', '2027-08-31',
      ]);
    });

    it('day 29 in February only in a leap year', () => {
      expect(run({ kind: 'MONTHLY_DAY', interval: 12, monthDay: 29 }, '2027-02-01', '2027-01-01', '2029-12-31')).toEqual(['2028-02-29']);
    });

    it('day 30 every second month from the first date\'s month, none in February', () => {
      expect(run({ kind: 'MONTHLY_DAY', interval: 2, monthDay: 30 }, '2026-12-15', '2026-12-01', '2027-06-30')).toEqual([
        '2026-12-30', '2027-04-30', '2027-06-30',
      ]);
    });

    it('the first month counts only from the first date', () => {
      expect(run({ kind: 'MONTHLY_DAY', interval: 1, monthDay: 5 }, '2027-01-10', '2027-01-01', '2027-03-31')).toEqual(['2027-02-05', '2027-03-05']);
    });
  });

  describe('monthly by ordinal weekday', () => {
    it('the first Monday', () => {
      expect(run({ kind: 'MONTHLY_WEEKDAY', interval: 1, ordinal: 1, weekday: 1 }, '2027-01-01', '2027-01-01', '2027-03-31')).toEqual([
        '2027-01-04', '2027-02-01', '2027-03-01',
      ]);
    });

    it('the fourth Friday', () => {
      expect(run({ kind: 'MONTHLY_WEEKDAY', interval: 1, ordinal: 4, weekday: 5 }, '2027-01-01', '2027-01-01', '2027-02-28')).toEqual(['2027-01-22', '2027-02-26']);
    });

    it('the last Friday in a 4- and a 5-Friday month', () => {
      // January 2027 has five Fridays (29th), February four (26th).
      expect(run({ kind: 'MONTHLY_WEEKDAY', interval: 1, ordinal: -1, weekday: 5 }, '2027-01-01', '2027-01-01', '2027-02-28')).toEqual(['2027-01-29', '2027-02-26']);
    });

    it('every third month across a year', () => {
      expect(run({ kind: 'MONTHLY_WEEKDAY', interval: 3, ordinal: 2, weekday: 3 }, '2026-11-01', '2026-11-01', '2027-08-31')).toEqual([
        '2026-11-11', '2027-02-10', '2027-05-12', '2027-08-11',
      ]);
    });
  });
});
