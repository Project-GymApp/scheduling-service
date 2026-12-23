import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { decodeJwt } from 'jose';

export type Peer = 'people' | 'organization' | 'billing';

export interface Membership {
  membershipId: string;
  endDate: string;
  authorizedBranchIds: string[];
  includedActivityIds: string[];
}

export interface Seen {
  readonly peer: Peer;
  readonly method: string;
  readonly path: string;
  readonly headers: Record<string, string | undefined>;
  readonly body?: unknown;
}

export class FakePeers {
  private server?: Server;
  port = 0;
  readonly down = new Set<Peer>();
  readonly failing = new Set<Peer>();
  readonly malformed = new Set<Peer>();
  delayMs = 0;
  readonly slow = new Map<Peer, number>();
  readonly seen: Seen[] = [];

  readonly clients = new Map<string, { tenantId: string; status: 'ACTIVE' | 'INACTIVE'; displayName: string; email: string | null }>();
  readonly staff = new Map<string, { tenantId: string; active: boolean; displayName: string }>();
  readonly branches = new Map<string, { tenantId: string; status: 'ACTIVE' | 'INACTIVE'; name: string }>();
  readonly timezones = new Map<string, string>();
  readonly gyms = new Map<string, string>();
  readonly memberships = new Map<string, Membership>();
  readonly pages = new Map<string, string>();

  static async start(): Promise<FakePeers> {
    const f = new FakePeers();
    const server = createServer((req, res) => void f.handle(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    f.port = (server.address() as AddressInfo).port;
    f.server = server;
    return f;
  }

  url(peer: Peer): string {
    return `http://127.0.0.1:${this.port}/${peer}`;
  }

  client(tenantId: string, opts: { status?: 'ACTIVE' | 'INACTIVE'; displayName?: string; email?: string | null } = {}): string {
    const id = randomUUID();
    this.clients.set(id, { tenantId, status: opts.status ?? 'ACTIVE', displayName: opts.displayName ?? 'Ana Ruiz', email: opts.email === undefined ? 'ana@example.test' : opts.email });
    return id;
  }

  staffMember(tenantId: string, opts: { active?: boolean; displayName?: string } = {}): string {
    const id = randomUUID();
    this.staff.set(id, { tenantId, active: opts.active ?? true, displayName: opts.displayName ?? 'Laura Gómez' });
    return id;
  }

  branch(tenantId: string, opts: { status?: 'ACTIVE' | 'INACTIVE'; name?: string } = {}): string {
    const id = randomUUID();
    this.branches.set(id, { tenantId, status: opts.status ?? 'ACTIVE', name: opts.name ?? 'Sede Norte' });
    return id;
  }

  gym(tenantId: string, opts: { timezone?: string; name?: string } = {}): void {
    this.timezones.set(tenantId, opts.timezone ?? 'America/Bogota');
    this.gyms.set(tenantId, opts.name ?? 'Gimnasio Central');
  }

  page(tenantId: string): string {
    const slug = `gym-${randomUUID().slice(0, 8)}`;
    this.pages.set(slug, tenantId);
    return slug;
  }

  membership(clientId: string, m: Partial<Membership> & { authorizedBranchIds: string[] }): void {
    this.memberships.set(clientId, {
      membershipId: m.membershipId ?? randomUUID(),
      endDate: m.endDate ?? new Date(Date.now() + 30 * 86_400_000).toISOString(),
      authorizedBranchIds: m.authorizedBranchIds,
      includedActivityIds: m.includedActivityIds ?? [],
    });
  }

  calls(peer: Peer, pathPrefix: string): Seen[] {
    return this.seen.filter((s) => s.peer === peer && s.path.startsWith(pathPrefix));
  }

  async stop(): Promise<void> {
    const s = this.server;
    this.server = undefined;
    if (s) await new Promise<void>((resolve) => { s.closeAllConnections(); s.close(() => resolve()); });
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://x');
    const [, prefix, ...rest] = url.pathname.split('/');
    const peer = prefix as Peer;
    const path = '/' + rest.join('/');
    const raw = await new Promise<string>((resolve) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => resolve(b));
    });
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
    this.seen.push({ peer, method: req.method ?? 'GET', path: path + url.search, body, headers: {
      authorization: req.headers.authorization, 'x-virtue-tenant-id': req.headers['x-virtue-tenant-id'] as string | undefined, traceparent: req.headers.traceparent as string | undefined,
    } });
    if (this.down.has(peer)) return void req.socket.destroy();
    const delay = this.delayMs + (this.slow.get(peer) ?? 0);
    if (delay) await new Promise((r) => setTimeout(r, delay));
    if (this.failing.has(peer)) return void res.writeHead(503).end();
    const json = (status: number, b?: unknown) =>
      void res.writeHead(status, { 'content-type': 'application/json' }).end(b === undefined ? '' : JSON.stringify(this.malformed.has(peer) && status === 200 ? { unexpected: true } : b));

    const claims = bearer(req);
    const service = (aud: string, scope: string) =>
      claims?.token_use === 'service' && claims.aud === aud && typeof claims.scope === 'string' && claims.scope.split(' ').includes(scope);
    const tenant = req.headers['x-virtue-tenant-id'] as string | undefined;

    if (peer === 'people') {
      let m = /^\/internal\/v1\/clients\/([^/]+)\/summary$/.exec(path);
      if (m) {
        if (!service('people', 'people:person-summary')) return json(401);
        if (!tenant) return json(400);
        const c = this.clients.get(m[1]);
        if (!c || c.tenantId !== tenant) return json(404);
        return json(200, { clientId: m[1], userId: randomUUID(), displayName: c.displayName, status: c.status, mainBranchId: null });
      }
      m = /^\/internal\/v1\/staff\/([^/]+)\/active$/.exec(path);
      if (m) {
        if (!service('people', 'people:staff-active')) return json(401);
        if (!tenant) return json(400);
        const s = this.staff.get(m[1]);
        if (!s || s.tenantId !== tenant) return json(404);
        return json(200, { staffId: m[1], userId: randomUUID(), active: s.active });
      }
      m = /^\/internal\/v1\/clients\/([^/]+)\/email$/.exec(path);
      if (m) {
        if (!service('people', 'people:client-email-read')) return json(401);
        if (!tenant) return json(400);
        const c = this.clients.get(m[1]);
        if (!c || c.tenantId !== tenant) return json(404);
        return json(200, { clientId: m[1], userId: randomUUID(), email: c.email, displayName: c.displayName, status: c.status });
      }
      if (path === '/internal/v1/people/summaries' && req.method === 'POST') {
        if (!service('people', 'people:person-summaries')) return json(401);
        if (!tenant) return json(400);
        const ids = (body ?? {}) as { clientIds?: string[]; staffIds?: string[] };
        if ((ids.clientIds?.length ?? 0) + (ids.staffIds?.length ?? 0) > 500) return json(422);
        const clients = (ids.clientIds ?? []).filter((id) => this.clients.get(id)?.tenantId === tenant)
          .map((id) => ({ clientId: id, displayName: this.clients.get(id)!.displayName, status: this.clients.get(id)!.status }));
        const staff = (ids.staffIds ?? []).filter((id) => this.staff.get(id)?.tenantId === tenant)
          .map((id) => ({ staffId: id, displayName: this.staff.get(id)!.displayName, status: 'ACTIVE' }));
        return json(200, { clients, staff });
      }
      return json(404);
    }

    if (peer === 'organization') {
      const identity = /^\/internal\/v1\/tenants\/([^/]+)\/identity$/.exec(path);
      if (identity) {
        if (!service('organization', 'organization:tenant-identity')) return json(401);
        const name = this.gyms.get(identity[1]);
        return name ? json(200, { tenantId: identity[1], name, slug: 'gym' }) : json(404);
      }
      const shown = /^\/internal\/v1\/tenants\/by-slug\/([^/]+)\/page$/.exec(path);
      if (shown) {
        if (!service('organization', 'organization:public-page')) return json(401);
        const tenantId = this.pages.get(shown[1]);
        if (!tenantId) return json(404);
        const activeBranchIds = [...this.branches].filter(([, b]) => b.tenantId === tenantId && b.status === 'ACTIVE').map(([id]) => id);
        return json(200, { tenantId, slug: shown[1], name: this.gyms.get(tenantId), timezone: this.timezones.get(tenantId), activeBranchIds });
      }
      if (path === '/internal/v1/branches') {
        if (!service('organization', 'organization:branches-list')) return json(401);
        if (!tenant) return json(400);
        const items = [...this.branches.entries()].filter(([, b]) => b.tenantId === tenant).map(([branchId, b]) => ({ branchId, name: b.name, status: b.status }));
        const from = Number(url.searchParams.get('cursor') ?? 0);
        return json(200, { items: items.slice(from, from + 2), nextCursor: from + 2 < items.length ? String(from + 2) : null });
      }
      const sessionTenant = claims && claims.token_use === undefined ? claims.tenant : undefined;
      if (typeof sessionTenant !== 'string') return json(401);
      if (path === '/api/v1/tenant/context') {
        const timezone = this.timezones.get(sessionTenant);
        return timezone ? json(200, { slug: 'gym', name: this.gyms.get(sessionTenant), logo: null, currency: 'COP', timezone, whatsapp: null, phone: null }) : json(404);
      }
      if (claims?.staff === undefined) return json(401);
      if (path === '/internal/v1/configuration') {
        const tz = this.timezones.get(sessionTenant);
        return tz ? json(200, { currency: 'COP', timezone: tz, enrollmentFee: 0 }) : json(404);
      }
      const b = /^\/internal\/v1\/branches\/([^/]+)$/.exec(path);
      const branch = b ? this.branches.get(b[1]) : undefined;
      if (!branch || branch.tenantId !== sessionTenant) return json(404);
      return json(200, { branchId: b![1], name: branch.name, status: branch.status, city: 'Bogota' });
    }

    if (peer === 'billing') {
      const m = /^\/internal\/v1\/clients\/([^/]+)\/booking-eligibility$/.exec(path);
      if (!m) return json(404);
      if (!service('billing', 'billing:booking-eligibility')) return json(401);
      if (!tenant) return json(400);
      const client = this.clients.get(m[1]);
      const ms = client?.tenantId === tenant ? this.memberships.get(m[1]) : undefined;
      if (!ms) return json(200, { active: false, membershipId: null, endDate: null, authorizedBranchIds: [], includedActivityIds: [] });
      return json(200, { active: true, ...ms });
    }
    return json(404);
  }
}

function bearer(req: IncomingMessage): Record<string, unknown> | undefined {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  try {
    return token ? (decodeJwt(token) as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}
