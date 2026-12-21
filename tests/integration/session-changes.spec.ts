import { addDays } from '../../src/series/recurrence';
import { asOwner } from '../support/db';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** US5-1 to US5-3, FR-008 to FR-011, R-1011: one session's edit, a series change from a date, the capacity guard. */
describe('changing sessions and series', () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
    await asOwner('INSERT INTO scheduling_settings (tenant_id, booking_horizon_days) VALUES ($1, 30)', [gym.tenantId]);
  });

  afterAll(() => service.stop());

  const read = (path: string) => service.call('GET', path, gym.manager);
  const sessionsOf = (seriesId: string) =>
    asOwner<{ id: string; local_date: string; start_time: string; capacity: number; status: string; detached: boolean; series_id: string }>(
      "SELECT id, to_char(local_date, 'YYYY-MM-DD') AS local_date, start_time::text, capacity, status, detached, series_id FROM sessions WHERE series_id = $1 OR id IN (SELECT id FROM sessions WHERE series_id IN (SELECT id FROM series WHERE previous_series_id = $1)) ORDER BY local_date",
      [seriesId],
    );

  /** A daily series (every weekday) from tomorrow, 18:00-19:00, capacity 5. */
  async function daily() {
    const res = await service.call('POST', '/api/v1/series', gym.manager, {
      activityId: await gym.activity(),
      branchId: gym.branchId,
      rule: { kind: 'WEEKLY', interval: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] },
      startTime: '18:00',
      endTime: '19:00',
      leaderStaffId: gym.leaderId,
      capacity: 5,
      firstDate: addDays(gym.today, 1),
    });
    expect(res.status).toBe(201);
    return { seriesId: res.body.series.seriesId as string, etag: res.etag! };
  }

  it('edits one session: detached, its instants moved, nothing else touched; refuses below its bookings and a stale version', async () => {
    const { seriesId } = await daily();
    const [first, second] = await sessionsOf(seriesId);
    expect((await gym.book(gym.member(), first.id)).status).toBe(201);
    expect((await gym.book(gym.member(), first.id)).status).toBe(201);
    const { etag } = await read(`/api/v1/sessions/${first.id}`);

    const low = await service.call('PATCH', `/api/v1/sessions/${first.id}`, gym.manager, { capacity: 1 }, { 'If-Match': etag! });
    expect([low.status, low.body.type, low.body.booked]).toEqual([409, expect.stringMatching(/below-booked$/), 2]);
    expect((await service.call('PATCH', `/api/v1/sessions/${first.id}`, gym.manager, { branchId: gym.branchId }, { 'If-Match': etag! })).status).toBe(400);

    const moved = await service.call('PATCH', `/api/v1/sessions/${first.id}`, gym.manager, { startTime: '07:00', endTime: '08:00', capacity: 2 }, { 'If-Match': etag! });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ startTime: '07:00', endTime: '08:00', capacity: 2, booked: 2, warnings: [] });
    expect(moved.body.startsAt).toBe(new Date(`${first.local_date}T12:00:00Z`).toISOString());
    expect((await service.call('PATCH', `/api/v1/sessions/${first.id}`, gym.manager, { capacity: 3 }, { 'If-Match': etag! })).status).toBe(412);

    const after = await sessionsOf(seriesId);
    expect(after.find((x) => x.id === first.id)).toMatchObject({ detached: true });
    expect(after.find((x) => x.id === second.id)).toMatchObject({ detached: false, start_time: '18:00:00', capacity: 5 });
  });

  it('changes a series from a date: earlier and detached untouched, matching dates moved with bookings, the rest cancelled, new ones written', async () => {
    const { seriesId, etag } = await daily();
    const before = await sessionsOf(seriesId);
    const from = before[3].local_date;
    const detachedId = before[4].id;
    const kept = before.find((x) => x.local_date > from && x.id !== detachedId && new Date(`${x.local_date}T00:00:00Z`).getUTCDay() === 1)!;
    const gone = before.find((x) => x.local_date > from && x.id !== detachedId && new Date(`${x.local_date}T00:00:00Z`).getUTCDay() === 2)!;
    const client = gym.member();
    expect((await gym.book(client, kept.id)).status).toBe(201);
    expect((await gym.book(gym.member(), gone.id)).status).toBe(201);
    const d = await read(`/api/v1/sessions/${detachedId}`);
    expect((await service.call('PATCH', `/api/v1/sessions/${detachedId}`, gym.manager, { capacity: 4 }, { 'If-Match': d.etag! })).status).toBe(200);

    const res = await service.call('POST', `/api/v1/series/${seriesId}/change`, gym.manager, { fromDate: from, rule: { kind: 'WEEKLY', interval: 1, weekdays: [1, 3, 5] }, startTime: '19:00', endTime: '20:00' }, { 'If-Match': etag });
    expect(res.status).toBe(200);
    expect(res.body.series).toMatchObject({ firstDate: from, previousSeriesId: seriesId, startTime: '19:00' });
    expect(res.body.cancelled).toBeGreaterThan(0);
    const newId = res.body.series.seriesId;

    const all = await sessionsOf(seriesId);
    expect(all.filter((x) => x.local_date < from).every((x) => x.series_id === seriesId && x.start_time === '18:00:00' && x.status === 'SCHEDULED')).toBe(true);
    expect(all.find((x) => x.id === detachedId)).toMatchObject({ series_id: newId, status: 'SCHEDULED', start_time: '18:00:00', detached: true });
    expect(all.find((x) => x.id === kept.id)).toMatchObject({ series_id: newId, start_time: '19:00:00', status: 'SCHEDULED' });
    expect(all.find((x) => x.id === gone.id)).toMatchObject({ status: 'CANCELLED' });
    const [{ status }] = await asOwner<{ status: string }>('SELECT status FROM bookings WHERE session_id = $1', [kept.id]);
    expect(status).toBe('ACTIVE');
    const old = await read(`/api/v1/series/${seriesId}`);
    expect(old.body.lastDate).toBe(addDays(from, -1));
  });

  it('a series change never writes a second session on a date edited, moved or cancelled one by one; ending the new series reaches them', async () => {
    const { seriesId, etag } = await daily();
    const before = await sessionsOf(seriesId);
    const [edited, moved, cancelled] = [before[4], before[5], before[6]];
    const write = async (id: string, path: string, body?: unknown) => {
      const { etag: v } = await read(`/api/v1/sessions/${id}`);
      return service.call(body ? 'PATCH' : 'POST', `/api/v1/sessions/${id}${path}`, gym.manager, body, { 'If-Match': v! });
    };
    expect((await write(edited.id, '', { capacity: 4 })).status).toBe(200);
    // Moved onto a date that has its own session of the series: both stand.
    expect((await write(moved.id, '', { localDate: before[8].local_date, startTime: '09:00', endTime: '10:00' })).status).toBe(200);
    expect((await write(cancelled.id, '/cancel')).status).toBe(200);

    const res = await service.call('POST', `/api/v1/series/${seriesId}/change`, gym.manager, { fromDate: before[3].local_date, startTime: '19:00', endTime: '20:00' }, { 'If-Match': etag });
    expect(res.status).toBe(200);
    const newId = res.body.series.seriesId;
    const after = (await sessionsOf(seriesId)).filter((x) => x.local_date >= before[3].local_date);
    const on = (date: string) => after.filter((x) => x.local_date === date).map((x) => [x.id, x.start_time, x.status, x.series_id]);
    expect(on(edited.local_date)).toEqual([[edited.id, '18:00:00', 'SCHEDULED', newId]]);
    expect(on(moved.local_date)).toEqual([]);
    expect(on(cancelled.local_date)).toEqual([[cancelled.id, '18:00:00', 'CANCELLED', newId]]);
    expect(on(before[8].local_date)).toHaveLength(2);

    const end = await service.call('POST', `/api/v1/series/${newId}/end`, gym.manager, { lastDate: before[3].local_date }, { 'If-Match': res.etag! });
    expect(end.status).toBe(200);
    const left = (await sessionsOf(seriesId)).filter((x) => x.local_date > before[3].local_date && x.status === 'SCHEDULED');
    expect(left).toEqual([]);
  });

  it('days a change dropped come back when a later change produces them again', async () => {
    const { seriesId, etag } = await daily();
    const before = await sessionsOf(seriesId);
    const from = before[3].local_date;
    const weekly = await service.call('POST', `/api/v1/series/${seriesId}/change`, gym.manager, { fromDate: from, rule: { kind: 'WEEKLY', interval: 1, weekdays: [1] } }, { 'If-Match': etag });
    const back = await service.call('POST', `/api/v1/series/${weekly.body.series.seriesId}/change`, gym.manager, { fromDate: addDays(from, 1), rule: { kind: 'WEEKLY', interval: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] } }, { 'If-Match': weekly.etag! });
    expect(back.status).toBe(200);
    const dates = await asOwner<{ d: string }>("SELECT to_char(local_date, 'YYYY-MM-DD') AS d FROM sessions WHERE series_id = $1 AND status = 'SCHEDULED' ORDER BY 1", [back.body.series.seriesId]);
    expect(dates.map((x) => x.d)).toEqual(before.filter((x) => x.local_date > from).map((x) => x.local_date));
  });

  it('refuses a series change that leaves a session below its bookings, changing nothing', async () => {
    const { seriesId, etag } = await daily();
    const [, , target] = await sessionsOf(seriesId);
    for (let i = 0; i < 3; i++) expect((await gym.book(gym.member(), target.id)).status).toBe(201);
    const res = await service.call('POST', `/api/v1/series/${seriesId}/change`, gym.manager, { fromDate: target.local_date, capacity: 2 }, { 'If-Match': etag });
    expect([res.status, res.body.type]).toEqual([409, expect.stringMatching(/below-booked$/)]);
    expect(res.body.sessions).toEqual([{ sessionId: target.id, localDate: target.local_date, booked: 3 }]);
    const again = await read(`/api/v1/series/${seriesId}`);
    expect([again.body.version, again.body.lastDate]).toEqual([1, null]);
  });

  it('ends a series: later sessions cancelled, detached ones too; idempotent', async () => {
    const { seriesId, etag } = await daily();
    const rows = await sessionsOf(seriesId);
    const last = rows[1].local_date;
    const res = await service.call('POST', `/api/v1/series/${seriesId}/end`, gym.manager, { lastDate: last }, { 'If-Match': etag });
    expect([res.status, res.body.lastDate, res.body.status]).toEqual([200, last, 'ENDED']);
    const after = await sessionsOf(seriesId);
    expect(after.filter((x) => x.status === 'SCHEDULED').map((x) => x.local_date)).toEqual([rows[0].local_date, last]);
    expect((await service.call('POST', `/api/v1/series/${seriesId}/end`, gym.manager, { lastDate: last }, { 'If-Match': etag })).status).toBe(200);
  });
});
