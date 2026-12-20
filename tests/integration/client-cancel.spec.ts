import { asOwner } from '../support/db';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** FR-019, US3: a client gives up a place before the start; it is kept and the place freed. */
describe('a client cancels their place', () => {
  let service: RunningService;
  let gym: Gym;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
  });

  afterAll(() => service.stop());

  const cancel = async (clientId: string, bookingId: string) =>
    service.call('POST', `/api/v1/me/bookings/${bookingId}/cancel`, await service.issuer.clientSession(gym.tenantId, clientId));
  const placesOf = async (sessionId: string) => (await asOwner<{ booked_count: number }>('SELECT booked_count FROM sessions WHERE id = $1', [sessionId]))[0].booked_count;

  it('frees the place, keeps the booking, is idempotent, and lets the client book again', async () => {
    const sessionId = await gym.session({ capacity: 1 });
    const clientId = gym.member();
    const { bookingId } = (await gym.book(clientId, sessionId)).body.booking;
    expect(await placesOf(sessionId)).toBe(1);

    const res = await cancel(clientId, bookingId);
    expect([res.status, res.body.status]).toEqual([200, 'CANCELLED_BY_CLIENT']);
    expect(await placesOf(sessionId)).toBe(0);
    const [row] = await asOwner<{ ended_by_type: string }>('SELECT ended_by_type FROM bookings WHERE id = $1', [bookingId]);
    expect(row.ended_by_type).toBe('CLIENT');

    expect((await cancel(clientId, bookingId)).status).toBe(200);
    expect(await placesOf(sessionId)).toBe(0);

    expect((await gym.book(clientId, sessionId)).status).toBe(201);
    const [{ n }] = await asOwner<{ n: string }>('SELECT count(*) AS n FROM cancellation_notices n JOIN bookings b ON b.id = n.booking_id WHERE b.session_id = $1', [sessionId]);
    expect(Number(n)).toBe(0);
  });

  it("refuses after the start, and answers 404 for another client's booking", async () => {
    const sessionId = await gym.session({ inDays: 1 });
    const clientId = gym.member();
    const { bookingId } = (await gym.book(clientId, sessionId)).body.booking;
    expect((await cancel(gym.member(), bookingId)).status).toBe(404);

    await asOwner("UPDATE sessions SET starts_at = now() - interval '1 minute', ends_at = now() + interval '59 minutes' WHERE id = $1", [sessionId]);
    const late = await cancel(clientId, bookingId);
    expect([late.status, late.body.type]).toEqual([409, expect.stringMatching(/session-started$/)]);
    expect(await placesOf(sessionId)).toBe(1);
  });
});
