import { randomUUID } from 'node:crypto';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** C34 (contracts/internal-contracts.md): Catalog reads an activity of the gym named in the header. */
describe('C34 get activity', () => {
  let service: RunningService;
  let gym: Gym;
  let activityId: string;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
    activityId = await gym.activity('INCLUDED', 'Yoga C34');
  });

  afterAll(() => service.stop());

  const get = async (id: string, tenantId: string | undefined, token?: string) =>
    service.call('GET', `/internal/v1/activities/${id}`, token ?? (await service.issuer.service()), undefined, tenantId ? { 'X-Virtue-Tenant-Id': tenantId } : {});

  it('answers name, kind and status, nothing more', async () => {
    const res = await get(activityId, gym.tenantId);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ activityId, name: 'Yoga C34', kind: 'INCLUDED', status: 'ACTIVE' });
  });

  it("answers another gym's activity as unknown", async () => {
    const other = await Gym.open(service);
    const [theirs, unknown] = [await get(activityId, other.tenantId), await get(randomUUID(), other.tenantId)];
    expect([theirs.status, unknown.status]).toEqual([404, 404]);
  });

  it('refuses a missing header, a wrong scope, a wrong audience and a staff session', async () => {
    expect((await get(activityId, undefined)).status).toBe(400);
    expect((await get(activityId, gym.tenantId, await service.issuer.service({ scope: 'scheduling:other' }))).status).toBe(403);
    expect((await get(activityId, gym.tenantId, await service.issuer.service({ aud: 'catalog' }))).status).toBe(401);
    expect((await get(activityId, gym.tenantId, gym.manager)).status).toBe(401);
  });
});
