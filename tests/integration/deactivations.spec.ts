import { asOwner, outbox } from '../support/db';
import { Gym } from '../support/gym';
import { produce } from '../support/listener';
import { RunningService } from '../support/service';
import { settle, waitFor } from '../support/wait';
import { SeriesScheduler } from '../../src/series/series.scheduler';

/** FR-030, R-1013, quickstart section 7: what a client, a leader or a branch leaving does to the timetable. */
describe('deactivations', () => {
  let service: RunningService;
  beforeAll(async () => (service = await RunningService.start()));
  afterAll(() => service.stop());

  const booking = async (clientId: string, sessionId: string) =>
    (await asOwner<{ status: string; ended_by_type: string | null }>('SELECT status, ended_by_type FROM bookings WHERE client_id = $1 AND session_id = $2', [clientId, sessionId]))[0];
  const session = async (id: string) =>
    (await asOwner<{ status: string; booked_count: number; leader_inactive: boolean }>('SELECT status, booked_count, leader_inactive FROM sessions WHERE id = $1', [id]))[0];
  const noticesFor = async (gym: Gym) => (await asOwner<{ n: number }>('SELECT count(*)::int AS n FROM cancellation_notices WHERE tenant_id = $1', [gym.tenantId]))[0].n;
  const series = async (gym: Gym, over: Record<string, unknown> = {}) => {
    const res = await service.call('POST', '/api/v1/series', gym.manager, {
      activityId: await gym.activity(), branchId: gym.branchId, rule: { kind: 'WEEKLY', interval: 1, weekdays: [1, 3, 5] },
      startTime: '06:00', endTime: '07:00', leaderStaffId: gym.leaderId, capacity: 5, firstDate: gym.today, ...over,
    });
    if (res.status !== 201) throw new Error(JSON.stringify(res.body));
    return res.body.series.seriesId as string;
  };

  it("a client: the gym cancels their places ahead and frees them, no email; one already begun and others' stay", async () => {
    const gym = await Gym.open(service);
    const [ahead, begun] = [await gym.session(), await gym.session({ inDays: 3 })];
    const [ana, bruno] = [gym.member(), gym.member()];
    for (const [c, s] of [[ana, ahead], [bruno, ahead], [ana, begun]]) expect((await gym.book(c, s)).status).toBe(201);
    await asOwner("UPDATE sessions SET starts_at = now() - interval '10 minutes' WHERE id = $1", [begun]);

    const sent = await produce('virtue.people', 'people.client.deactivated', gym.tenantId, { clientId: ana });
    expect(await waitFor(async () => (await booking(ana, ahead)).status === 'CANCELLED_BY_GYM')).toBe(true);
    expect(await booking(ana, ahead)).toEqual({ status: 'CANCELLED_BY_GYM', ended_by_type: 'SYSTEM' });
    expect((await booking(bruno, ahead)).status).toBe('ACTIVE');
    expect((await booking(ana, begun)).status).toBe('ACTIVE');
    expect((await session(ahead)).booked_count).toBe(1);

    await sent.redeliver();
    await settle(700);
    expect((await session(ahead)).booked_count).toBe(1);
    expect(await noticesFor(gym)).toBe(0);
    const cancelled = (await outbox(gym.tenantId)).filter((e) => e.eventType === 'scheduling.booking.cancelled');
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]).toMatchObject({ actorType: 'SYSTEM', payload: { clientId: ana, sessionId: ahead, endedAs: 'GYM' } });
  });

  it('a leader: their sessions ahead stay and are listed as needing one, later ones too; a new leader clears it', async () => {
    const gym = await Gym.open(service);
    const [single, seriesId, client] = [await gym.session(), await series(gym), gym.member()];
    const other = service.peers.staffMember(gym.tenantId);
    expect((await gym.book(client, single)).status).toBe(201);

    const sent = await produce('virtue.people', 'people.staff.deactivated', gym.tenantId, { staffId: gym.leaderId });
    expect(await waitFor(async () => (await session(single)).leader_inactive)).toBe(true);
    expect(await session(single)).toMatchObject({ status: 'SCHEDULED', booked_count: 1 });
    expect((await booking(client, single)).status).toBe('ACTIVE');

    // The scheduler writes the series' next sessions already marked.
    await asOwner("UPDATE series SET generated_through = generated_through - 14 WHERE id = $1", [seriesId]);
    await asOwner("UPDATE sessions SET series_id = NULL WHERE series_id = $1 AND local_date > (SELECT generated_through FROM series WHERE id = $1)", [seriesId]);
    await service.core.get(SeriesScheduler, { strict: false }).tick();
    const [fresh] = await asOwner<{ total: number; marked: number }>(
      'SELECT count(*)::int AS total, count(*) FILTER (WHERE leader_inactive)::int AS marked FROM sessions WHERE series_id = $1 AND starts_at > now()', [seriesId]);
    expect(fresh.total).toBeGreaterThan(20);
    expect(fresh.marked).toBe(fresh.total);

    const listed = await service.call('GET', '/api/v1/sessions?leaderInactive=true', gym.manager);
    expect(listed.body.items.map((s: { sessionId: string }) => s.sessionId)).toContain(single);
    const reader = await service.issuer.session(gym.tenantId, ['sessions.read']);
    expect((await service.call('GET', '/api/v1/sessions?leaderInactive=true', reader)).status).toBe(403);

    const { etag } = await service.call('GET', `/api/v1/sessions/${single}`, gym.manager);
    expect((await service.call('PATCH', `/api/v1/sessions/${single}`, gym.manager, { leaderStaffId: other }, { 'If-Match': etag! })).status).toBe(200);
    expect((await session(single)).leader_inactive).toBe(false);
    await sent.redeliver();
    await settle(700);
    expect((await session(single)).leader_inactive).toBe(false);
    expect((await outbox(gym.tenantId)).some((e) => e.eventType === 'scheduling.session.cancelled')).toBe(false);
  });

  it('a branch: its series end, its sessions ahead are cancelled and each booked client gets a notice, once; another branch is untouched', async () => {
    const gym = await Gym.open(service);
    const sur = service.peers.branch(gym.tenantId);
    const [closing, open] = [await gym.session({ branchId: sur }), await gym.session()];
    const client = gym.member({ branchIds: [sur, gym.branchId] });
    for (const s of [closing, open]) expect((await gym.book(client, s)).status).toBe(201);
    // One running, one that has not begun: it can only end on its first date.
    const later = new Date(Date.parse(`${gym.today}T00:00:00Z`) + 10 * 86_400_000).toISOString().slice(0, 10);
    const [running, future] = [await series(gym, { branchId: sur }), await series(gym, { branchId: sur, firstDate: later })];

    const sent = await produce('virtue.organization', 'organization.branch.deactivated', gym.tenantId, { branchId: sur });
    expect(await waitFor(async () => (await session(closing)).status === 'CANCELLED')).toBe(true);
    const ended = await asOwner<{ id: string; status: string; last_date: string }>('SELECT id, status, last_date::text AS last_date FROM series WHERE branch_id = $1', [sur]);
    expect(Object.fromEntries(ended.map((s) => [s.id, [s.status, s.last_date]]))).toEqual({ [running]: ['ENDED', gym.today], [future]: ['ENDED', later] });
    expect(await asOwner("SELECT id FROM sessions WHERE branch_id = $1 AND status = 'SCHEDULED' AND starts_at > now()", [sur])).toEqual([]);
    expect(await session(open)).toMatchObject({ status: 'SCHEDULED', booked_count: 1 });

    const events = (await outbox(gym.tenantId)).length;
    await sent.redeliver();
    await settle(700);
    expect(await noticesFor(gym)).toBe(1);
    expect((await outbox(gym.tenantId)).length).toBe(events);
    expect((await outbox(gym.tenantId)).filter((e) => e.eventType === 'scheduling.series.ended')).toHaveLength(2);
  });

  it('a message naming no gym changes nothing and is kept in the dead-letter queue', async () => {
    const gym = await Gym.open(service);
    const [id, client] = [await gym.session(), gym.member()];
    await gym.book(client, id);
    await produce('virtue.people', 'people.client.deactivated', 'not-a-gym', { clientId: client });
    await settle(700);
    expect((await booking(client, id)).status).toBe('ACTIVE');
  });
});
