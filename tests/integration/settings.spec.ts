import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** FR-020, Q5: the booking horizon is the gym's own, 7 days until changed. */
describe('scheduling settings', () => {
  let service: RunningService;
  beforeAll(async () => (service = await RunningService.start()));
  afterAll(() => service.stop());

  const PATH = '/api/v1/scheduling/settings';
  const put = (gym: Gym, days: unknown, version?: string) => service.call('PUT', PATH, gym.manager, { bookingHorizonDays: days }, version ? { 'If-Match': version } : {});

  it('answers 7 days as version 0, and a change moves what a client may book', async () => {
    const gym = await Gym.open(service);
    const first = await service.call('GET', PATH, gym.manager);
    expect([first.body, first.etag]).toEqual([{ bookingHorizonDays: 7 }, '"0"']);
    const [sessionId, client] = [await gym.session({ inDays: 12 }), gym.member()];
    expect((await gym.book(client, sessionId)).body.type).toMatch(/outside-horizon$/);

    const changed = await put(gym, 14, first.etag!);
    expect([changed.status, changed.body, changed.etag]).toEqual([200, { bookingHorizonDays: 14 }, '"1"']);
    expect((await gym.book(client, sessionId)).status).toBe(201);
    expect((await put(gym, 20, '"1"')).etag).toBe('"2"');
  });

  it('refuses a stale version, a missing one, a value outside 1-60 and a reader; another gym keeps its own', async () => {
    const [gym, other] = [await Gym.open(service), await Gym.open(service)];
    // Of two first writes one is refused.
    expect((await Promise.all([put(gym, 10, '"0"'), put(gym, 11, '"0"')])).map((r) => r.status).sort()).toEqual([200, 412]);
    expect((await put(gym, 12, '"9"')).status).toBe(412);
    expect((await put(gym, 12)).status).toBe(428);
    for (const bad of [0, 61, 7.5, '7']) expect([bad, (await put(gym, bad, '"1"')).status]).toEqual([bad, 400]);
    const reader = await service.issuer.session(gym.tenantId, ['sessions.read']);
    expect((await service.call('GET', PATH, reader)).status).toBe(200);
    expect((await service.call('PUT', PATH, reader, { bookingHorizonDays: 9 }, { 'If-Match': '"1"' })).status).toBe(403);
    expect((await service.call('GET', PATH, other.manager)).body).toEqual({ bookingHorizonDays: 7 });
  });
});
