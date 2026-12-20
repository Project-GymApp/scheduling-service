import { randomUUID } from 'node:crypto';
import { asOwner } from '../support/db';
import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

/** FR-021, US7, US4-3: the front desk books and cancels for a client under the client path's rules. */
describe('booking at the front desk', () => {
  let service: RunningService;
  let gym: Gym;
  let desk: string;
  let deskId: string;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
    deskId = service.peers.staffMember(gym.tenantId, { displayName: 'Rosa Díaz' });
    desk = await service.issuer.session(gym.tenantId, ['sessions.read', 'bookings.write'], deskId);
  });

  afterAll(() => service.stop());

  const bookFor = (token: string, sessionId: string, clientId: string) => service.call('POST', `/api/v1/sessions/${sessionId}/bookings`, token, { clientId });

  it('books with the same refusals as the client path, client-inactive included', async () => {
    const included = await gym.activity('INCLUDED');
    const sessionId = await gym.session({ activityId: included });
    for (const [clientId, slug] of [
      [gym.member({ status: 'INACTIVE' }), 'client-inactive'],
      [service.peers.client(gym.tenantId), 'no-active-membership'],
      [gym.member(), 'activity-not-included'],
    ] as const) {
      const res = await bookFor(desk, sessionId, clientId);
      expect([res.status, res.body.type]).toEqual([422, expect.stringMatching(new RegExp(`/${slug}$`))]);
    }
    expect((await bookFor(desk, sessionId, randomUUID())).status).toBe(404);
    const full = await gym.session({ capacity: 1 });
    expect((await bookFor(desk, full, gym.member())).status).toBe(201);
    expect((await bookFor(desk, full, gym.member())).body.type).toMatch(/\/full$/);
  });

  it('records who booked, lists attendees apart from cancellations, and cancels as the client would', async () => {
    const sessionId = await gym.session();
    const byDesk = gym.member();
    const byClient = gym.member();
    const { bookingId } = (await bookFor(desk, sessionId, byDesk)).body.booking;
    expect((await gym.book(byClient, sessionId)).status).toBe(201);
    const [row] = await asOwner<{ booked_by_type: string; booked_by_staff_id: string }>('SELECT booked_by_type, booked_by_staff_id FROM bookings WHERE id = $1', [bookingId]);
    expect(row).toEqual({ booked_by_type: 'STAFF', booked_by_staff_id: deskId });

    const cancelled = await service.call('POST', `/api/v1/bookings/${bookingId}/cancel`, desk);
    expect([cancelled.status, cancelled.body.status]).toEqual([200, 'CANCELLED_BY_CLIENT']);
    const [ended] = await asOwner<{ ended_by_type: string; ended_by_staff_id: string }>('SELECT ended_by_type, ended_by_staff_id FROM bookings WHERE id = $1', [bookingId]);
    expect(ended).toEqual({ ended_by_type: 'STAFF', ended_by_staff_id: deskId });

    const list = await service.call('GET', `/api/v1/sessions/${sessionId}/bookings`, desk);
    expect(list.status).toBe(200);
    expect(list.body.active).toEqual([expect.objectContaining({ clientId: byClient, clientName: 'Ana Ruiz', bookedByType: 'CLIENT', bookedByStaffName: null })]);
    expect(list.body.cancelled).toEqual([expect.objectContaining({ bookingId, bookedByType: 'STAFF', bookedByStaffName: 'Rosa Díaz', endedAs: 'CLIENT', endedAt: expect.any(String) })]);

    const tab = await service.call('GET', `/api/v1/clients/${byDesk}/bookings?scope=past`, desk);
    expect(tab.body.items).toEqual([expect.objectContaining({ bookingId, endedAs: 'CLIENT' })]);
  });

  it('lets a .own holder book and see attendees only in the sessions they lead', async () => {
    const coach = await service.issuer.session(gym.tenantId, ['sessions.read.own', 'bookings.write'], gym.leaderId);
    const mine = await gym.session();
    const otherLeader = service.peers.staffMember(gym.tenantId);
    const other = await gym.session({ startTime: '20:00', endTime: '21:00' });
    await asOwner('UPDATE sessions SET leader_staff_id = $2 WHERE id = $1', [other, otherLeader]);

    expect((await bookFor(coach, mine, gym.member())).status).toBe(201);
    expect((await bookFor(coach, other, gym.member())).status).toBe(404);
    expect((await service.call('GET', `/api/v1/sessions/${mine}/bookings`, coach)).status).toBe(200);
    expect((await service.call('GET', `/api/v1/sessions/${other}/bookings`, coach)).status).toBe(404);

    const { bookingId } = (await bookFor(desk, other, gym.member())).body.booking;
    expect((await service.call('POST', `/api/v1/bookings/${bookingId}/cancel`, coach)).status).toBe(404);
  });
});
