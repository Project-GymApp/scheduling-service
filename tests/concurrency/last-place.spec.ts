import { Metrics } from '../../src/observability/metrics';
import { asOwner } from '../support/db';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** SC-003, FR-017: 50 eligible clients at once on one place, twenty times - exactly one booking each time. */
describe('the last place', () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
  });

  afterAll(() => service.stop());

  it('is taken by exactly one of 50 simultaneous bookings, in each of 20 runs', async () => {
    const activityId = await gym.activity();
    for (let run = 0; run < 20; run++) {
      const sessionId = await gym.session({ activityId, capacity: 1, startTime: `${String(6 + (run % 12)).padStart(2, '0')}:00`, endTime: `${String(6 + (run % 12)).padStart(2, '0')}:30`, inDays: 1 + Math.floor(run / 12) });
      const clients = Array.from({ length: 50 }, () => gym.member());
      const answers = await Promise.all(clients.map((c) => gym.book(c, sessionId)));
      const statuses = answers.map((a) => a.status);
      expect(statuses.filter((s) => s === 201)).toHaveLength(1);
      expect(answers.filter((a) => a.status !== 201).every((a) => a.status === 409 && /\/full$/.test(a.body.type))).toBe(true);
      const [row] = await asOwner<{ booked_count: number; n: string }>(
        "SELECT booked_count, (SELECT count(*) FROM bookings b WHERE b.session_id = s.id AND b.status = 'ACTIVE') AS n FROM sessions s WHERE id = $1",
        [sessionId],
      );
      expect([row.booked_count, Number(row.n)]).toEqual([1, 1]);
    }
    // The outcomes are counted, by outcome alone: no gym, no person.
    const lines = (await service.core.get(Metrics, { strict: false }).scrape()).split('\n').filter((l) => l.startsWith('scheduling_bookings_total'));
    expect(lines.sort()).toEqual(['scheduling_bookings_total{outcome="full"} 980', 'scheduling_bookings_total{outcome="made"} 20']);
  }, 300_000);
});
