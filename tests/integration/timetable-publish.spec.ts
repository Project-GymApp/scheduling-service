import { randomUUID } from 'node:crypto';
import { addDays } from '../../src/series/recurrence';
import { localDateOf } from '../../src/sessions/local-time';
import { asOwner } from '../support/db';
import { RunningService } from '../support/service';

/** US1: activities, single sessions and series, the refusals, and the overlap warning (FR-001-FR-007, FR-006a). */
describe('publishing the timetable', () => {
  let service: RunningService;
  const tenant = randomUUID();
  let manager: string;
  let branchId: string;
  let leaderId: string;
  const today = localDateOf(new Date(), 'America/Bogota');

  beforeAll(async () => {
    service = await RunningService.start();
    service.peers.gym(tenant, { timezone: 'America/Bogota' });
    branchId = service.peers.branch(tenant);
    leaderId = service.peers.staffMember(tenant, { displayName: 'Laura Coach' });
    manager = await service.issuer.session(tenant);
  });

  afterAll(() => service.stop());

  const activity = async (name: string, kind = 'FREE') => {
    const res = await service.call('POST', '/api/v1/activities', manager, { name, kind });
    expect(res.status).toBe(201);
    return res.body as { activityId: string; version: number };
  };

  const session = (activityId: string, over: Record<string, unknown> = {}) =>
    service.call('POST', '/api/v1/sessions', manager, {
      activityId, branchId, localDate: addDays(today, 3), startTime: '07:00', endTime: '08:00', leaderStaffId: leaderId, capacity: 12, ...over,
    });

  describe('activities', () => {
    it('creates, renames, and refuses a duplicate name and a PAID kind', async () => {
      const yoga = await activity('Yoga');
      const renamed = await service.call('PATCH', `/api/v1/activities/${yoga.activityId}`, manager, { name: 'Yoga flow' }, { 'if-match': `"${yoga.version}"` });
      expect(renamed.status).toBe(200);
      expect(renamed.body).toMatchObject({ name: 'Yoga flow', version: yoga.version + 1 });
      expect(renamed.etag).toBe(`"${yoga.version + 1}"`);

      const dup = await service.call('POST', '/api/v1/activities', manager, { name: '  yoga FLOW ', kind: 'INCLUDED' });
      expect(dup.status).toBe(409);
      expect(dup.body.type).toMatch(/name-taken$/);

      expect((await service.call('POST', '/api/v1/activities', manager, { name: 'Spinning', kind: 'PAID' })).status).toBe(400);

      const stale = await service.call('PATCH', `/api/v1/activities/${yoga.activityId}`, manager, { name: 'Yoga' }, { 'if-match': `"${yoga.version}"` });
      expect(stale.status).toBe(412);

      const list = await service.call('GET', '/api/v1/activities?q=yoga', manager);
      expect(list.body.items.map((a: { name: string }) => a.name)).toEqual(['Yoga flow']);
    });

    it('lets a plan writer read the list but not write', async () => {
      const planner = await service.issuer.session(tenant, ['plans.write']);
      expect((await service.call('GET', '/api/v1/activities', planner)).status).toBe(200);
      expect((await service.call('POST', '/api/v1/activities', planner, { name: 'Box', kind: 'FREE' })).status).toBe(403);
    });
  });

  describe('sessions', () => {
    it('schedules a single session in local time with its leader and branch named', async () => {
      const { activityId } = await activity('Pilates');
      const res = await session(activityId);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        activityName: 'Pilates', branchName: expect.any(String), leaderName: 'Laura Coach',
        localDate: addDays(today, 3), startTime: '07:00', endTime: '08:00', capacity: 12, booked: 0, free: 12, status: 'SCHEDULED', warnings: [],
      });
      expect(res.body.startsAt).toBe(new Date(`${addDays(today, 3)}T12:00:00Z`).toISOString()); // Bogota is UTC-5

      const read = await service.call('GET', `/api/v1/sessions/${res.body.sessionId}`, manager);
      expect(read.status).toBe(200);
      expect(read.etag).toBe(`"${read.body.version}"`);
    });

    it('refuses each cause by name and writes nothing', async () => {
      const { activityId } = await activity('Crossfit');
      const before = await count(tenant);

      const closed = service.peers.branch(tenant, { status: 'INACTIVE' });
      expect((await session(activityId, { branchId: closed })).body.type).toMatch(/branch-not-active$/);

      const gone = service.peers.staffMember(tenant, { active: false });
      expect((await session(activityId, { leaderStaffId: gone })).body.type).toMatch(/leader-not-active$/);

      const backwards = await session(activityId, { startTime: '09:00', endTime: '08:00' });
      expect(backwards.status).toBe(422);
      expect(backwards.body.type).toMatch(/end-before-start$/);

      const archived = await activity('Zumba');
      expect((await service.call('POST', `/api/v1/activities/${archived.activityId}/archive`, manager, undefined, { 'if-match': `"${archived.version}"` })).status).toBe(200);
      const onArchived = await session(archived.activityId);
      expect(onArchived.status).toBe(422);
      expect(onArchived.body.type).toMatch(/activity-archived$/);

      expect(await count(tenant)).toBe(before);
    });

    it('answers 503 with a peer down and writes nothing', async () => {
      const { activityId } = await activity('Functional');
      const before = await count(tenant);
      for (const peer of ['people', 'organization'] as const) {
        service.peers.down.add(peer);
        try {
          const res = await session(activityId);
          expect(res.status).toBe(503);
        } finally {
          service.peers.down.delete(peer);
        }
      }
      expect(await count(tenant)).toBe(before);
    });

    it('saves an overlap of the same leader and names the overlapped session', async () => {
      const a = await activity('Open floor A');
      const b = await activity('Open floor B');
      const first = await session(a.activityId, { localDate: addDays(today, 5), startTime: '10:00', endTime: '11:00' });
      const second = await session(b.activityId, { localDate: addDays(today, 5), startTime: '10:30', endTime: '11:30' });
      expect(second.status).toBe(201);
      expect(second.body.overlapsLeader).toBe(true);
      expect(second.body.warnings).toEqual([{
        type: 'leader-overlap',
        sessions: [{ sessionId: first.body.sessionId, activityName: 'Open floor A', branchId, localDate: addDays(today, 5), startTime: '10:00', endTime: '11:00' }],
      }]);
    });
  });

  describe('series', () => {
    it('writes exactly the window ahead for an open series', async () => {
      const { activityId } = await activity('Daily stretch');
      const res = await service.call('POST', '/api/v1/series', manager, {
        activityId, branchId, rule: { kind: 'WEEKLY', interval: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] },
        startTime: '06:00', endTime: '06:30', leaderStaffId: leaderId, capacity: 20, firstDate: today,
      });
      expect(res.status).toBe(201);
      expect(res.body.generated).toBe(63);
      expect(res.body.series.generatedThrough).toBe(addDays(today, 62));
      const dates = await asOwner<{ min: string; max: string }>(
        "SELECT to_char(min(local_date), 'YYYY-MM-DD') AS min, to_char(max(local_date), 'YYYY-MM-DD') AS max FROM sessions WHERE series_id = $1",
        [res.body.series.seriesId],
      );
      expect(dates[0]).toEqual({ min: today, max: addDays(today, 62) });
    });

    it('stops at the last date and refuses a rule missing its fields', async () => {
      const { activityId } = await activity('Short course');
      const res = await service.call('POST', '/api/v1/series', manager, {
        activityId, branchId, rule: { kind: 'WEEKLY', interval: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] },
        startTime: '18:00', endTime: '19:00', leaderStaffId: leaderId, capacity: 8, firstDate: today, lastDate: addDays(today, 9),
      });
      expect(res.body.generated).toBe(10);

      const bad = await service.call('POST', '/api/v1/series', manager, {
        activityId, branchId, rule: { kind: 'MONTHLY_DAY', interval: 1 },
        startTime: '18:00', endTime: '19:00', leaderStaffId: leaderId, capacity: 8, firstDate: today,
      });
      expect(bad.status).toBe(400);
    });
  });
});

async function count(tenantId: string): Promise<number> {
  const rows = await asOwner<{ n: string }>('SELECT count(*) AS n FROM sessions WHERE tenant_id = $1', [tenantId]);
  return Number(rows[0].n);
}
