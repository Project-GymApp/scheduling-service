import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { appUrl, rawClient } from '../support/db';

/**
 * The schema holds the rules by itself, whatever the code does (T012):
 * forced RLS hides another gym's rows on every table, `virtue.platform` reads
 * `series` and `cancellation_notices` across gyms and writes nothing, the
 * application role has no DELETE, and a session cannot hold more bookings
 * than places.
 */
const TABLES = ['activities', 'series', 'sessions', 'bookings', 'scheduling_settings', 'cancellation_notices'];

describe('schema (T012)', () => {
  let db: Client;
  const a = randomUUID();
  const b = randomUUID();
  const rows: Record<string, { activity: string; series: string; session: string; booking: string }> = {};

  const inGym = async <T>(tenant: string | null, work: () => Promise<T>, platform = false): Promise<T> => {
    await db.query('BEGIN');
    try {
      if (tenant) await db.query("SELECT set_config('virtue.tenant_id', $1, true)", [tenant]);
      if (platform) await db.query("SELECT set_config('virtue.platform', 'on', true)");
      const r = await work();
      await db.query('COMMIT');
      return r;
    } catch (err) {
      await db.query('ROLLBACK');
      throw err;
    }
  };

  const seed = (tenant: string) =>
    inGym(tenant, async () => {
      const ids = { activity: randomUUID(), series: randomUUID(), session: randomUUID(), booking: randomUUID() };
      await db.query(`INSERT INTO activities (id, tenant_id, name, name_key, kind) VALUES ($1, $2, 'Yoga', 'yoga', 'FREE')`, [ids.activity, tenant]);
      await db.query(
        `INSERT INTO series (id, tenant_id, activity_id, branch_id, rule_kind, "interval", weekdays, start_time, end_time,
                             leader_staff_id, capacity, first_date, timezone, generated_through)
         VALUES ($1, $2, $3, $4, 'WEEKLY', 1, '{1,3}', '18:00', '19:00', $5, 2, '2027-01-04', 'America/Bogota', '2027-01-04')`,
        [ids.series, tenant, ids.activity, randomUUID(), randomUUID()],
      );
      await db.query(
        `INSERT INTO sessions (id, tenant_id, activity_id, branch_id, series_id, series_date, local_date, start_time, end_time, starts_at, ends_at,
                               leader_staff_id, capacity)
         VALUES ($1, $2, $3, $4, $5, '2027-01-04', '2027-01-04', '18:00', '19:00', '2027-01-04T23:00:00Z', '2027-01-05T00:00:00Z', $6, 2)`,
        [ids.session, tenant, ids.activity, randomUUID(), ids.series, randomUUID()],
      );
      await db.query(`INSERT INTO bookings (id, tenant_id, session_id, client_id, booked_by_type) VALUES ($1, $2, $3, $4, 'CLIENT')`, [ids.booking, tenant, ids.session, randomUUID()]);
      await db.query(`INSERT INTO scheduling_settings (tenant_id, booking_horizon_days) VALUES ($1, 14)`, [tenant]);
      await db.query(`INSERT INTO cancellation_notices (id, tenant_id, booking_id) VALUES ($1, $2, $3)`, [randomUUID(), tenant, ids.booking]);
      return ids;
    });

  beforeAll(async () => {
    db = await rawClient(appUrl());
    rows[a] = await seed(a);
    rows[b] = await seed(b);
  });

  afterAll(() => db.end());

  it("hides another gym's rows on every table", async () => {
    for (const table of TABLES) {
      const seen = await inGym(a, () => db.query<{ tenant_id: string }>(`SELECT tenant_id FROM ${table}`));
      expect(seen.rows.map((r) => r.tenant_id).filter((t) => t === b)).toEqual([]);
      expect(seen.rows.some((r) => r.tenant_id === a)).toBe(true);
    }
  });

  it('sees nothing without a gym', async () => {
    for (const table of TABLES) {
      expect((await inGym(null, () => db.query(`SELECT 1 FROM ${table}`))).rowCount).toBe(0);
    }
  });

  it("refuses a row written for another gym", async () => {
    await expect(
      inGym(a, () => db.query(`INSERT INTO activities (id, tenant_id, name, name_key, kind) VALUES ($1, $2, 'Spinning', 'spinning', 'FREE')`, [randomUUID(), b])),
    ).rejects.toThrow(/row-level security/);
  });

  it('reads series and cancellation notices across gyms under virtue.platform, and nothing else', async () => {
    const series = await inGym(null, () => db.query<{ tenant_id: string }>('SELECT tenant_id FROM series'), true);
    expect(series.rows.some((r) => r.tenant_id === a) && series.rows.some((r) => r.tenant_id === b)).toBe(true);
    const notices = await inGym(null, () => db.query<{ tenant_id: string }>('SELECT tenant_id FROM cancellation_notices'), true);
    expect(notices.rows.some((r) => r.tenant_id === a) && notices.rows.some((r) => r.tenant_id === b)).toBe(true);
    for (const table of ['activities', 'sessions', 'bookings', 'scheduling_settings']) {
      expect((await inGym(null, () => db.query(`SELECT 1 FROM ${table}`), true)).rowCount).toBe(0);
    }
  });

  it('writes nothing under virtue.platform alone', async () => {
    const updated = await inGym(null, () => db.query(`UPDATE series SET capacity = 9 WHERE id = $1`, [rows[a].series]), true);
    expect(updated.rowCount).toBe(0);
  });

  it('has no DELETE for the application role', async () => {
    for (const table of TABLES) {
      await expect(inGym(a, () => db.query(`DELETE FROM ${table}`))).rejects.toThrow(/permission denied/);
    }
  });

  it('refuses more bookings than places, and a second active booking for the same client', async () => {
    await expect(inGym(a, () => db.query(`UPDATE sessions SET booked_count = 3 WHERE id = $1`, [rows[a].session]))).rejects.toThrow(/sessions_booked/);
    const client = randomUUID();
    await inGym(a, () => db.query(`INSERT INTO bookings (id, tenant_id, session_id, client_id, booked_by_type) VALUES ($1, $2, $3, $4, 'CLIENT')`, [randomUUID(), a, rows[a].session, client]));
    await expect(
      inGym(a, () => db.query(`INSERT INTO bookings (id, tenant_id, session_id, client_id, booked_by_type) VALUES ($1, $2, $3, $4, 'CLIENT')`, [randomUUID(), a, rows[a].session, client])),
    ).rejects.toThrow(/bookings_one_active/);
  });

  it('ties rule columns to the rule kind', async () => {
    await expect(
      inGym(a, () =>
        db.query(
          `INSERT INTO series (id, tenant_id, activity_id, branch_id, rule_kind, "interval", month_day, start_time, end_time,
                               leader_staff_id, capacity, first_date, timezone, generated_through)
           VALUES ($1, $2, $3, $4, 'WEEKLY', 1, 5, '18:00', '19:00', $5, 2, '2027-01-04', 'America/Bogota', '2027-01-04')`,
          [randomUUID(), a, rows[a].activity, randomUUID(), randomUUID()],
        ),
      ),
    ).rejects.toThrow(/series_rule/);
  });
});
