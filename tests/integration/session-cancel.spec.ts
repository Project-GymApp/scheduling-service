import { asOwner } from '../support/db';
import { Gym } from '../support/gym';
import { EventListener } from '../support/listener';
import { RunningService } from '../support/service';
import { settle, waitFor } from '../support/wait';

/** US5-4, US5-5, FR-012, FR-013, R-1012: a cancelled session, its places, and the emails before the start only. */
describe('cancelling a session', () => {
  let service: RunningService;
  let gym: Gym;
  let mail: EventListener;
  let events: EventListener;

  beforeAll(async () => {
    service = await RunningService.start();
    gym = await Gym.open(service);
    mail = await EventListener.open('notification', 'message.send');
    events = await EventListener.open();
  });

  afterAll(async () => {
    await mail.close();
    await events.close();
    await service.stop();
  });

  const noticesOf = (sessionId: string) =>
    asOwner<{ status: string; client_id: string }>('SELECT n.status, b.client_id FROM cancellation_notices n JOIN bookings b ON b.id = n.booking_id WHERE b.session_id = $1', [sessionId]);
  const cancel = async (sessionId: string) => {
    const { etag } = await service.call('GET', `/api/v1/sessions/${sessionId}`, gym.manager);
    return service.call('POST', `/api/v1/sessions/${sessionId}/cancel`, gym.manager, undefined, { 'If-Match': etag! });
  };

  it('keeps the session and its bookings, frees the places, emails each client once with the gym, branch and class', async () => {
    const activityId = await gym.activity('FREE', 'Yoga al amanecer');
    const sessionId = await gym.session({ activityId, startTime: '06:00', endTime: '07:00' });
    const ana = gym.member();
    const noEmail = service.peers.client(gym.tenantId, { email: null });
    service.peers.membership(noEmail, { authorizedBranchIds: [gym.branchId] });
    expect((await gym.book(ana, sessionId)).status).toBe(201);
    expect((await gym.book(noEmail, sessionId)).status).toBe(201);
    await events.drain();

    const res = await cancel(sessionId);
    expect([res.status, res.body.status, res.body.booked]).toEqual([200, 'CANCELLED', 0]);
    const rows = await asOwner<{ status: string }>('SELECT status FROM bookings WHERE session_id = $1', [sessionId]);
    expect(rows.map((r) => r.status)).toEqual(['CANCELLED_BY_GYM', 'CANCELLED_BY_GYM']);

    const done = await waitFor(async () => {
      const n = await noticesOf(sessionId);
      return n.length === 2 && n.every((x) => x.status !== 'PENDING') ? n : undefined;
    });
    expect(Object.fromEntries(done!.map((n) => [n.client_id, n.status]))).toEqual({ [ana]: 'SENT', [noEmail]: 'NO_ADDRESS' });
    const sent = await mail.drain();
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({
      eventType: 'notification.message.send',
      tenantId: gym.tenantId,
      actorType: 'SYSTEM',
      payload: {
        type: 'SESSION_CANCELLED',
        to: 'ana@example.test',
        variables: { gymName: 'Gimnasio Central', clientDisplayName: 'Ana Ruiz', activityName: 'Yoga al amanecer', branchName: 'Sede Norte', startTime: '06:00' },
      },
    });
    expect(Number(sent[0].expiration)).toBeLessThanOrEqual(86_400_000);

    const published = await waitFor(async () => {
      const e = await events.drain();
      return e.length >= 3 ? e : undefined;
    });
    expect(published!.find((e) => e.routingKey === 'scheduling.session.cancelled')?.body.payload).toMatchObject({ sessionId, cancelledBookings: 2 });

    const columns = await asOwner<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_name = 'cancellation_notices'");
    expect(columns.map((c) => c.column_name)).not.toContain('email');
    const dump = JSON.stringify(await asOwner('SELECT * FROM cancellation_notices'));
    expect(dump).not.toContain('ana@example.test');

    expect((await cancel(sessionId)).status).toBe(200);
    expect(await noticesOf(sessionId)).toHaveLength(2);
  });

  it('emails nobody for a session already started, and abandons a notice whose session started meanwhile', async () => {
    const started = await gym.session();
    expect((await gym.book(gym.member(), started)).status).toBe(201);
    await asOwner("UPDATE sessions SET starts_at = now() - interval '1 minute' WHERE id = $1", [started]);
    expect((await cancel(started)).status).toBe(200);
    expect(await noticesOf(started)).toEqual([]);

    const later = await gym.session();
    expect((await gym.book(gym.member(), later)).status).toBe(201);
    service.peers.down.add('people');
    try {
      expect((await cancel(later)).status).toBe(200);
      await settle(600);
      await asOwner("UPDATE sessions SET starts_at = now() - interval '1 minute' WHERE id = $1", [later]);
      await asOwner("UPDATE cancellation_notices SET next_attempt_at = now() WHERE booking_id IN (SELECT id FROM bookings WHERE session_id = $1)", [later]);
    } finally {
      service.peers.down.delete('people');
    }
    expect(await waitFor(async () => ((await noticesOf(later))[0]?.status === 'ABANDONED' ? true : undefined))).toBe(true);
    expect(await mail.drain()).toEqual([]);
  });
});
