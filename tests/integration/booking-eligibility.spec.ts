import { addDays } from '../../src/series/recurrence';
import { asOwner } from '../support/db';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** FR-015 in order, each refusal recording nothing; C33 or C2 failing closed; the renewal notice (FR-016, FR-016a). */
describe('booking: eligibility and the session', () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
  });

  afterAll(() => service.stop());

  const bookingsOf = async (clientId: string) => Number((await asOwner<{ n: string }>('SELECT count(*) AS n FROM bookings WHERE client_id = $1', [clientId]))[0].n);
  const refused = async (clientId: string, sessionId: string, status: number, slug: string) => {
    const res = await gym.book(clientId, sessionId);
    expect([res.status, res.body.type]).toEqual([status, expect.stringMatching(new RegExp(`/${slug}$`))]);
    expect(await bookingsOf(clientId)).toBe(0);
  };

  it('books an eligible client and takes one place', async () => {
    const sessionId = await gym.session({ capacity: 3 });
    const clientId = gym.member();
    const res = await gym.book(clientId, sessionId);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ booking: { sessionId, clientId, status: 'ACTIVE' }, notice: null });
    const read = await service.call('GET', `/api/v1/sessions/${sessionId}`, gym.manager);
    expect([read.body.booked, read.body.free]).toEqual([1, 2]);
  });

  it('refuses the client causes in order, by name', async () => {
    const included = await gym.activity('INCLUDED');
    const sessionId = await gym.session({ activityId: included });
    const otherBranch = service.peers.branch(gym.tenantId, { name: 'Sede Sur' });

    await refused(gym.member({ status: 'INACTIVE', branchIds: [] }), sessionId, 422, 'client-inactive');
    await refused(service.peers.client(gym.tenantId), sessionId, 422, 'no-active-membership');
    await refused(gym.member({ branchIds: [otherBranch] }), sessionId, 422, 'branch-not-authorized');
    await refused(gym.member(), sessionId, 422, 'activity-not-included');
    expect((await gym.book(gym.member({ includedActivityIds: [included] }), sessionId)).status).toBe(201);
  });

  it("refuses the session's own causes in order, by name", async () => {
    const cancelled = await gym.session();
    await asOwner("UPDATE sessions SET status = 'CANCELLED', cancelled_at = now(), cancelled_by_type = 'STAFF', cancelled_by_staff_id = $2 WHERE id = $1", [cancelled, gym.leaderId]);
    await refused(gym.member(), cancelled, 409, 'session-cancelled');

    await refused(gym.member(), await gym.session({ inDays: -1 }), 409, 'session-started');
    await refused(gym.member(), await gym.session({ inDays: 9 }), 409, 'outside-horizon');

    const one = await gym.session({ capacity: 1 });
    expect((await gym.book(gym.member(), one)).status).toBe(201);
    await refused(gym.member(), one, 409, 'full');

    const twice = await gym.session();
    const client = gym.member();
    expect((await gym.book(client, twice)).status).toBe(201);
    const again = await gym.book(client, twice);
    expect([again.status, again.body.type]).toEqual([409, expect.stringMatching(/already-booked$/)]);
    const [row] = await asOwner<{ booked_count: number }>('SELECT booked_count FROM sessions WHERE id = $1', [twice]);
    expect(row.booked_count).toBe(1);
  });

  it('answers 404 for another gym\'s session', async () => {
    const other = await Gym.open(service);
    const res = await gym.book(gym.member(), await other.session());
    expect(res.status).toBe(404);
  });

  it.each([
    ['billing', 'down'],
    ['billing', 'failing'],
    ['billing', 'malformed'],
    ['billing', 'slow'],
    ['people', 'down'],
    ['people', 'failing'],
    ['people', 'slow'],
  ] as const)('fails closed when %s is %s: 503 eligibility-unavailable, nothing recorded', async (peer, how) => {
    const sessionId = await gym.session();
    const clientId = gym.member();
    if (how === 'slow') service.peers.slow.set(peer, 1500);
    else service.peers[how].add(peer);
    try {
      await refused(clientId, sessionId, 503, 'eligibility-unavailable');
    } finally {
      service.peers.slow.delete(peer);
      service.peers.down.delete(peer);
      service.peers.failing.delete(peer);
      service.peers.malformed.delete(peer);
    }
  });

  it('books a session after the membership ends, with the renewal notice', async () => {
    const endDate = new Date(`${addDays(gym.today, 1)}T12:00:00Z`).toISOString();
    const res = await gym.book(gym.member({ endDate }), await gym.session({ inDays: 3 }));
    expect(res.status).toBe(201);
    expect(res.body.notice).toEqual({ type: 'membership-ends-before-session', endDate });
  });
});
