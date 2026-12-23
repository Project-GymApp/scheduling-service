import { randomUUID } from 'node:crypto';
import { addDays } from '../../src/series/recurrence';
import { localDateOf } from '../../src/sessions/local-time';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

describe('the week on the page of a gym (017 FR-002, FR-003)', () => {
  let service: RunningService;

  beforeAll(async () => (service = await RunningService.start()));
  afterAll(() => service.stop());

  const week = (gym: Gym, token = gym.manager) => service.call('GET', '/api/v1/page-week', token);

  it('lists each class with five fields and no other, by date and time, the same for staff and clients', async () => {
    const gym = await Gym.open(service);
    const yoga = await gym.activity('FREE', 'Yoga');
    await gym.session({ activityId: yoga, inDays: 2, startTime: '18:00', endTime: '19:00' });
    await gym.session({ activityId: yoga, inDays: 1, startTime: '06:30', endTime: '07:30' });
    const res = await week(gym);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        { activityName: 'Yoga', branchId: gym.branchId, localDate: addDays(gym.today, 1), startTime: '06:30', endTime: '07:30' },
        { activityName: 'Yoga', branchId: gym.branchId, localDate: addDays(gym.today, 2), startTime: '18:00', endTime: '19:00' },
      ],
    });
    expect((await week(gym, await service.issuer.clientSession(gym.tenantId, randomUUID()))).body).toEqual(res.body);
    expect((await service.call('GET', '/api/v1/page-week')).status).toBe(401);
  });

  it('leaves out what is cancelled, at a closed branch or of another gym, and shows identical classes once', async () => {
    const gym = await Gym.open(service);
    const other = await Gym.open(service);
    await other.session({ inDays: 1 });
    const spinning = await gym.activity('FREE', 'Spinning');
    const closing = service.peers.branch(gym.tenantId, { name: 'Sede Sur' });
    service.peers.branch(gym.tenantId, { name: 'Sede Este' });
    await gym.session({ activityId: spinning, inDays: 1, branchId: closing });
    service.peers.branches.get(closing)!.status = 'INACTIVE';
    const cancelled = await gym.session({ activityId: spinning, inDays: 1, startTime: '08:00', endTime: '09:00' });
    const read = await service.call('GET', `/api/v1/sessions/${cancelled}`, gym.manager);
    expect((await service.call('POST', `/api/v1/sessions/${cancelled}/cancel`, gym.manager, {}, { 'if-match': read.etag! })).status).toBe(200);
    await gym.session({ activityId: spinning, inDays: 3 });
    await gym.session({ activityId: spinning, inDays: 3 });
    expect((await week(gym)).body.items).toEqual([
      { activityName: 'Spinning', branchId: gym.branchId, localDate: addDays(gym.today, 3), startTime: '10:00', endTime: '11:00' },
    ]);
  });

  it.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago'])('counts seven days from today in %s, two places that never share a date', async (timezone) => {
    const gym = await Gym.open(service);
    service.peers.gym(gym.tenantId, { timezone });
    const today = localDateOf(new Date(), timezone);
    const activityId = await gym.activity();
    const offset = (day: string) => Math.round((Date.parse(day) - Date.parse(gym.today)) / 86_400_000);
    for (const day of [1, 6, 7]) await gym.session({ activityId, inDays: offset(addDays(today, day)) });
    expect((await week(gym)).body.items.map((i: { localDate: string }) => i.localDate)).toEqual([addDays(today, 1), addDays(today, 6)]);
  });

  it('says it cannot tell when Organization does not answer', async () => {
    const gym = await Gym.open(service);
    service.peers.down.add('organization');
    try {
      expect((await week(gym)).status).toBe(503);
    } finally {
      service.peers.down.delete('organization');
    }
  });
});
