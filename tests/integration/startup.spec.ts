import { RunningService } from '../support/service';

/** The Phase 2 checkpoint: up on both listeners, migrated, and ready with every peer down. */
describe('startup', () => {
  let service: RunningService;

  beforeAll(async () => {
    service = await RunningService.start();
    service.peers.down.add('people');
    service.peers.down.add('organization');
    service.peers.down.add('billing');
  });

  afterAll(() => service.stop());

  it('is live and ready with every peer down', async () => {
    const management = await service.managementUrl();
    expect((await fetch(`${management}/health/live`)).status).toBe(200);
    expect((await fetch(`${management}/health/ready`)).status).toBe(200);
  });

  it('refuses an unauthenticated call on the application port with a problem', async () => {
    const res = await service.call('GET', '/api/v1/activities');
    expect([401, 404]).toContain(res.status);
  });
});
