import type { INestApplicationContext } from '@nestjs/common';
import { createCore, serve, shutdown } from '../../src/app';
import type { Listeners } from '../../src/common/interfaces/listeners.interface';
import { appUrl, ownerUrl } from './db';
import { FakePeers } from './peers';
import { TestIssuer } from './tokens';

/**
 * One running instance with its own Auth stand-in (key set, token endpoint and
 * this service's key pair) and stand-ins for People, Organization and Membership & Billing,
 * plus helpers to call it as a staff member or with a service token.
 */
export class RunningService {
  private constructor(
    readonly core: INestApplicationContext,
    readonly listeners: Listeners,
    readonly issuer: TestIssuer,
    readonly peers: FakePeers,
    readonly base: string,
  ) {}

  static async start(overrides: Record<string, string> = {}): Promise<RunningService> {
    const issuer = await TestIssuer.start();
    const peers = await FakePeers.start();
    const core = await createCore({
      DATABASE_URL: appUrl(),
      MIGRATION_DATABASE_URL: ownerUrl(),
      BROKER_URL: process.env.TEST_AMQP_URL!,
      AUTH_JWKS_URL: issuer.jwksUrl,
      AUTH_TOKEN_URL: issuer.tokenUrl,
      SCHEDULING_SERVICE_KEY_FILE: issuer.keyFile,
      SCHEDULING_SERVICE_KEY_ID: 'test-client-1',
      PEOPLE_BASE_URL: peers.url('people'),
      ORGANIZATION_BASE_URL: peers.url('organization'),
      BILLING_BASE_URL: peers.url('billing'),
      DEPENDENCY_TIMEOUT_MS: '1000',
      DEPENDENCY_RETRIES: '0',
      RELAY_INTERVAL_MS: '200',
      SCHEDULER_INTERVAL_MS: '3600000',
      NOTICE_INTERVAL_MS: '200',
      ...overrides,
    });
    const listeners = await serve(core, { application: 0, management: 0 });
    const base = (await listeners.application.getUrl()).replace('[::1]', '127.0.0.1');
    return new RunningService(core, listeners, issuer, peers, base);
  }

  async managementUrl(): Promise<string> {
    return (await this.listeners.management.getUrl()).replace('[::1]', '127.0.0.1');
  }

  /** A JSON call with `token` as bearer; returns status, parsed body and the ETag. */
  async call(method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (text ? JSON.parse(text) : undefined) as any, etag: res.headers.get('etag') };
  }

  async stop(): Promise<void> {
    await shutdown(this.core, this.listeners);
    await this.peers.stop();
    await this.issuer.stop();
  }
}
