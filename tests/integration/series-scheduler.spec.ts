import { randomUUID } from 'node:crypto';
import { SeriesScheduler } from '../../src/series/series.scheduler';
import { addDays } from '../../src/series/recurrence';
import { localDateOf } from '../../src/sessions/local-time';
import { asOwner } from '../support/db';
import { RunningService } from '../support/service';

/** R-1002: one pass extends every gym's active series to the window; a repeat writes nothing; an ended series stays. */
describe('series scheduler', () => {
  let service: RunningService;
  let scheduler: SeriesScheduler;

  beforeAll(async () => {
    service = await RunningService.start();
    scheduler = service.core.get(SeriesScheduler);
  });

  afterAll(() => service.stop());

  /** A daily series in a new gym, then cut back as if the scheduler had not run for a while. */
  const cutBackSeries = async (timezone: string) => {
    const tenant = randomUUID();
    service.peers.gym(tenant, { timezone });
    const branchId = service.peers.branch(tenant);
    const leaderStaffId = service.peers.staffMember(tenant);
    const token = await service.issuer.session(tenant);
    const { activityId } = (await service.call('POST', '/api/v1/activities', token, { name: 'Daily', kind: 'FREE' })).body;
    const today = localDateOf(new Date(), timezone);
    const res = await service.call('POST', '/api/v1/series', token, {
      activityId, branchId, rule: { kind: 'WEEKLY', interval: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] },
      startTime: '07:00', endTime: '08:00', leaderStaffId, capacity: 10, firstDate: today,
    });
    const seriesId = res.body.series.seriesId as string;
    await asOwner('DELETE FROM sessions WHERE series_id = $1 AND local_date > $2', [seriesId, addDays(today, 5)]);
    await asOwner('UPDATE series SET generated_through = $2 WHERE id = $1', [seriesId, addDays(today, 5)]);
    return { seriesId, today };
  };

  const state = async (seriesId: string) => {
    const [row] = await asOwner<{ n: string; through: string }>(
      "SELECT (SELECT count(*) FROM sessions WHERE series_id = $1) AS n, to_char(generated_through, 'YYYY-MM-DD') AS through FROM series WHERE id = $1",
      [seriesId],
    );
    return { sessions: Number(row.n), through: row.through };
  };

  it('extends two gyms in one pass, and a second pass changes nothing', async () => {
    const bogota = await cutBackSeries('America/Bogota');
    const madrid = await cutBackSeries('Europe/Madrid');
    expect((await state(bogota.seriesId)).sessions).toBe(6);

    await scheduler.tick();
    expect(await state(bogota.seriesId)).toEqual({ sessions: 63, through: addDays(bogota.today, 62) });
    expect(await state(madrid.seriesId)).toEqual({ sessions: 63, through: addDays(madrid.today, 62) });

    await scheduler.tick();
    expect((await state(bogota.seriesId)).sessions).toBe(63);
    expect((await state(madrid.seriesId)).sessions).toBe(63);
  });

  it('leaves an ended series where it stopped', async () => {
    const ended = await cutBackSeries('America/Bogota');
    await asOwner("UPDATE series SET status = 'ENDED' WHERE id = $1", [ended.seriesId]);
    await scheduler.tick();
    expect((await state(ended.seriesId)).sessions).toBe(6);
  });
});
