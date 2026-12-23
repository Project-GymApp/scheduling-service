import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

describe('isolation', () => {
  let service: RunningService;
  let a: Gym;
  let b: Gym;
  const ids = { activity: '', session: '', series: '', booking: '', client: '' };

  beforeAll(async () => {
    service = await RunningService.start();
    a = await Gym.open(service);
    b = await Gym.open(service);
    await a.session();
    ids.activity = await b.activity();
    ids.session = await b.session({ activityId: ids.activity });
    ids.client = b.member();
    ids.booking = (await b.book(ids.client, ids.session)).body.booking.bookingId;
    ids.series = (
      await service.call('POST', '/api/v1/series', b.manager, {
        activityId: ids.activity,
        branchId: b.branchId,
        rule: { kind: 'WEEKLY', interval: 1, weekdays: [1] },
        startTime: '06:00',
        endTime: '07:00',
        leaderStaffId: b.leaderId,
        capacity: 5,
        firstDate: b.today,
      })
    ).body.series.seriesId;
  });

  afterAll(() => service.stop());

  type Route = { method: string; path: string; id?: keyof typeof ids; body?: unknown; ifMatch?: boolean };
  const STAFF: Route[] = [
    { method: 'GET', path: '/api/v1/activities' },
    { method: 'POST', path: '/api/v1/activities', body: { name: 'x', kind: 'FREE' } },
    { method: 'GET', path: '/api/v1/activities/{id}', id: 'activity' },
    { method: 'PATCH', path: '/api/v1/activities/{id}', id: 'activity', body: { name: 'y' }, ifMatch: true },
    { method: 'POST', path: '/api/v1/activities/{id}/archive', id: 'activity', ifMatch: true },
    { method: 'POST', path: '/api/v1/activities/{id}/reactivate', id: 'activity', ifMatch: true },
    { method: 'GET', path: '/api/v1/sessions' },
    { method: 'POST', path: '/api/v1/sessions', body: {} },
    { method: 'GET', path: '/api/v1/sessions/{id}', id: 'session' },
    { method: 'PATCH', path: '/api/v1/sessions/{id}', id: 'session', body: { capacity: 9 }, ifMatch: true },
    { method: 'POST', path: '/api/v1/sessions/{id}/cancel', id: 'session', ifMatch: true },
    { method: 'GET', path: '/api/v1/sessions/{id}/bookings', id: 'session' },
    { method: 'POST', path: '/api/v1/sessions/{id}/bookings', id: 'session', body: { clientId: randomUUID() } },
    { method: 'GET', path: '/api/v1/series' },
    { method: 'POST', path: '/api/v1/series', body: {} },
    { method: 'GET', path: '/api/v1/series/{id}', id: 'series' },
    { method: 'POST', path: '/api/v1/series/{id}/change', id: 'series', body: { fromDate: '2099-01-01' }, ifMatch: true },
    { method: 'POST', path: '/api/v1/series/{id}/end', id: 'series', body: { lastDate: '2099-01-01' }, ifMatch: true },
    { method: 'POST', path: '/api/v1/bookings/{id}/cancel', id: 'booking' },
    { method: 'GET', path: '/api/v1/clients/{clientId}/bookings', id: 'client' },
    { method: 'GET', path: '/api/v1/scheduling/settings' },
    { method: 'PUT', path: '/api/v1/scheduling/settings', body: { bookingHorizonDays: 7 }, ifMatch: true },
  ];
  const ME: Route[] = [
    { method: 'GET', path: '/api/v1/me/timetable' },
    { method: 'GET', path: '/api/v1/me/bookings' },
    { method: 'POST', path: '/api/v1/me/bookings', body: { sessionId: randomUUID() } },
    { method: 'POST', path: '/api/v1/me/bookings/{bookingId}/cancel', id: 'booking' },
  ];

  const ANY_SESSION: Route[] = [{ method: 'GET', path: '/api/v1/page-week' }];

  const at = (r: Route, id?: string) => r.path.replace(/\{[^}]+\}/, id ?? (r.id ? ids[r.id] : ''));
  const call = (r: Route, token: string, id?: string) => service.call(r.method, at(r, id), token, r.body, r.ifMatch ? { 'If-Match': '"1"' } : undefined);
  const strip = (x: { status: number; body: unknown }) => ({ status: x.status, body: JSON.stringify(x.body ?? null).replace(/"traceId":"[^"]+"/, '') });

  it('covers every documented route', () => {
    const yaml = readFileSync(join(__dirname, '../../openapi/scheduling.yaml'), 'utf8');
    const documented: string[] = [];
    let path = '';
    for (const line of yaml.split('\n')) {
      const p = /^ {2}(\/\S+):/.exec(line);
      if (p) path = p[1].startsWith('/api/') ? p[1] : '';
      const m = /^ {4}(get|post|put|patch|delete):/.exec(line);
      if (m && path) documented.push(`${m[1].toUpperCase()} ${path}`);
    }
    expect([...STAFF, ...ME, ...ANY_SESSION].map((r) => `${r.method} ${r.path}`).sort()).toEqual(documented.sort());
  });

  it("answers gym B's ids to gym A exactly as ids that never existed", async () => {
    for (const r of STAFF.filter((x) => x.id)) {
      const [theirs, unknown] = [await call(r, a.manager), await call(r, a.manager, randomUUID())];
      expect([`${r.method} ${r.path}`, strip(theirs)]).toEqual([`${r.method} ${r.path}`, strip(unknown)]);
      if (r.path !== '/api/v1/clients/{clientId}/bookings') expect([r.path, theirs.status]).toEqual([r.path, 404]);
    }
    const clientA = a.member();
    const theirs = await service.call('POST', `/api/v1/me/bookings/${ids.booking}/cancel`, await service.issuer.clientSession(a.tenantId, clientA));
    expect(theirs.status).toBe(404);
    expect((await a.book(clientA, ids.session)).status).toBe(404);
  });

  it("lists nothing of gym B in gym A's lists", async () => {
    const from = a.today;
    const to = new Date(Date.parse(`${from}T00:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10);
    const sessions = await service.call('GET', `/api/v1/sessions?from=${from}&to=${to}`, a.manager);
    expect(sessions.status).toBe(200);
    expect(JSON.stringify(sessions.body)).not.toContain(ids.session);
    for (const p of ['/api/v1/activities', '/api/v1/series', `/api/v1/clients/${ids.client}/bookings?scope=upcoming`]) {
      const res = await service.call('GET', p, a.manager);
      expect([p, res.status]).toEqual([p, 200]);
      for (const id of Object.values(ids)) expect(JSON.stringify(res.body)).not.toContain(id);
    }
  });

  it("shows nobody of gym A a class of gym B in the week of the page, whether staff or client", async () => {
    for (const token of [a.manager, await service.issuer.clientSession(a.tenantId, a.member())]) {
      const week = await service.call('GET', '/api/v1/page-week', token);
      expect(week.status).toBe(200);
      expect(JSON.stringify(week.body)).not.toContain(b.branchId);
    }
  });

  it("meets a .own holder with other leaders' sessions as unknown", async () => {
    const coach = await service.issuer.session(b.tenantId, ['sessions.read.own', 'bookings.write'], randomUUID());
    for (const r of STAFF.filter((x) => x.id === 'session' || x.id === 'booking')) {
      const [theirs, unknown] = [await call(r, coach), await call(r, coach, randomUUID())];
      expect([r.path, strip(theirs)]).toEqual([r.path, strip(unknown)]);
    }
    const listed = await service.call('GET', `/api/v1/sessions?from=${b.today}&to=${b.today}`, coach);
    expect(JSON.stringify(listed.body)).not.toContain(ids.session);
  });

  it('refuses a client token on every staff route and a staff token on every /me route', async () => {
    const client = await service.issuer.clientSession(a.tenantId, a.member());
    for (const r of STAFF) expect([r.method, r.path, (await call(r, client)).status]).toEqual([r.method, r.path, 401]);
    for (const r of ME) expect([r.method, r.path, (await call(r, a.manager)).status]).toEqual([r.method, r.path, 401]);
  });
});
