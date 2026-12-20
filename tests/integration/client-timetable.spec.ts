import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** FR-022, SC-006, R-1009: what a client sees, and that it matches the staff view. */
describe("the client's timetable", () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
  });

  afterAll(() => service.stop());

  const timetable = async (clientId: string, query = '') => service.call('GET', `/api/v1/me/timetable${query}`, await service.issuer.clientSession(gym.tenantId, clientId));

  it('shows only authorized branches, nothing past the horizon, and the same free places as the staff view', async () => {
    const sur = service.peers.branch(gym.tenantId, { name: 'Sede Sur' });
    const near = await gym.session({ inDays: 1, capacity: 5 });
    await gym.session({ inDays: 1, branchId: sur });
    await gym.session({ inDays: 8 });
    const clientId = gym.member();
    const other = gym.member();
    expect((await gym.book(other, near)).status).toBe(201);

    const res = await timetable(clientId);
    expect(res.status).toBe(200);
    expect(res.body.horizonDays).toBe(7);
    expect(res.body.membership).toEqual({ endDate: expect.any(String) });
    expect(res.body.items.map((i: { sessionId: string }) => i.sessionId)).toEqual([near]);
    const staff = await service.call('GET', `/api/v1/sessions/${near}`, gym.manager);
    expect(res.body.items[0]).toMatchObject({ free: staff.body.free, booked: false, canBook: true, reason: null, branchName: 'Sede Norte', leaderName: 'Laura Gómez' });
    expect(staff.body.free).toBe(4);
  });

  it('marks a booked session, an excluded activity and a full one', async () => {
    const included = await gym.activity('INCLUDED');
    const mine = await gym.session({ inDays: 2, startTime: '07:00', endTime: '08:00' });
    const excluded = await gym.session({ inDays: 2, activityId: included, startTime: '09:00', endTime: '10:00' });
    const full = await gym.session({ inDays: 2, capacity: 1, startTime: '12:00', endTime: '13:00' });
    const clientId = gym.member();
    expect((await gym.book(clientId, mine)).status).toBe(201);
    expect((await gym.book(gym.member(), full)).status).toBe(201);

    const items = (await timetable(clientId, `?from=${gym.today}`)).body.items as Array<{ sessionId: string; booked: boolean; canBook: boolean; reason: string | null }>;
    const of = (id: string) => items.find((i) => i.sessionId === id);
    expect(of(mine)).toMatchObject({ booked: true, canBook: false, reason: 'already-booked' });
    expect(of(excluded)).toMatchObject({ canBook: false, reason: 'activity-not-included' });
    expect(of(full)).toMatchObject({ canBook: false, reason: 'full' });
  });

  it('answers an empty list with no-active-membership, and still lists sessions when C33 is down', async () => {
    const res = await timetable(service.peers.client(gym.tenantId));
    expect(res.body).toMatchObject({ membership: null, reason: 'no-active-membership', items: [] });

    await gym.session({ inDays: 1, startTime: '15:00', endTime: '16:00' });
    service.peers.down.add('billing');
    try {
      const down = await timetable(gym.member());
      expect(down.status).toBe(200);
      expect(down.body.items.length).toBeGreaterThan(0);
      expect(down.body.items.every((i: { canBook: unknown; reason: string }) => i.canBook === null && i.reason === 'eligibility-unavailable')).toBe(true);
    } finally {
      service.peers.down.delete('billing');
    }
  });

  it('lists my upcoming bookings with the notice, and refuses a staff token', async () => {
    const endDate = new Date(Date.now() + 86_400_000).toISOString();
    const clientId = gym.member({ endDate });
    const sessionId = await gym.session({ inDays: 3, startTime: '19:00', endTime: '20:00' });
    expect((await gym.book(clientId, sessionId)).status).toBe(201);
    const token = await service.issuer.clientSession(gym.tenantId, clientId);
    const upcoming = await service.call('GET', '/api/v1/me/bookings?scope=upcoming', token);
    expect(upcoming.body.items).toEqual([expect.objectContaining({ sessionId, status: 'ACTIVE', endedAs: null, notice: { type: 'membership-ends-before-session', endDate } })]);
    expect((await service.call('GET', '/api/v1/me/bookings?scope=past', token)).body.items).toEqual([]);
    expect((await service.call('GET', '/api/v1/me/timetable', gym.manager)).status).toBe(401);
  });
});
