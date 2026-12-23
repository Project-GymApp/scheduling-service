import { Gym } from '../support/gym';
import { RunningService } from '../support/service';

describe('contract: the week on the page of a gym, without a session (017)', () => {
  let service: RunningService;
  let gym: Gym;
  let slug: string;

  beforeAll(async () => {
    service = await RunningService.start({ PUBLIC_READS_PER_SOURCE_HOUR: '20' });
    gym = await Gym.open(service);
    slug = service.peers.page(gym.tenantId);
    await gym.session();
  });

  afterAll(() => service.stop());

  const read = (code: string, from = '10.0.0.1') =>
    service.call('GET', `/public/v1/gyms/${code}/week`, undefined, undefined, { 'x-forwarded-for': from });

  it('answers what a session of the gym reads, keeps nothing and sets no cookie', async () => {
    const res = await read(slug);
    expect([res.status, res.body]).toEqual([200, (await service.call('GET', '/api/v1/page-week', gym.manager)).body]);
    expect(res.body.items).toHaveLength(1);
    expect([res.headers.get('cache-control'), res.headers.get('set-cookie')]).toEqual(['no-store', null]);
  });

  it('answers the same for a page that is off and a code nobody has', async () => {
    const off = service.peers.page(gym.tenantId);
    service.peers.pages.delete(off);
    const answers = [];
    for (const code of [off, 'nadie', '%2e%2e%2fstatus']) {
      const res = await read(code);
      answers.push([res.status, { ...res.body, traceId: 'one' }, res.headers.get('cache-control')]);
    }
    expect(answers[0]).toMatchObject([404, { type: 'https://virtue.app/errors/page-not-found' }, 'no-store']);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  });

  it('says it cannot tell when Organization does not answer', async () => {
    service.peers.down.add('organization');
    expect(await read(slug)).toMatchObject({ status: 503, body: { type: 'https://virtue.app/errors/dependency-unavailable' } });
    service.peers.down.delete('organization');
    expect((await read(slug)).status).toBe(200);
  });

  it('limits a source, believing only the address the edge wrote', async () => {
    for (let i = 0; i < 20; i++) expect((await read(slug, `198.51.100.${i}, 203.0.113.7`)).status).toBe(200);
    const res = await read(slug, '198.51.100.99, 203.0.113.7');
    expect([res.status, res.body.type]).toEqual([429, 'https://virtue.app/errors/rate-limited']);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(3000);
    expect((await read(slug, '203.0.113.8')).status).toBe(200);
  });
});
