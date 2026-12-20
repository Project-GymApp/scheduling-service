import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiError } from '../common/errors/api-error';
import type { AppConfig } from '../config/app-config';
import { BulkSummariesDto } from './dto/bulk-summaries.dto';
import { ClientEmailDto } from './dto/client-email.dto';
import { PersonSummaryDto } from './dto/person-summary.dto';
import { StaffActiveDto } from './dto/staff-active.dto';
import { readAs } from './http';
import type { ClientAddress } from './interfaces/client-address.interface';
import type { Names } from './interfaces/names.interface';
import { PeerCaller } from './peer-caller.service';
import { ServiceTokenClient } from './service-token.client';

/** C3 accepts at most 500 ids per request. */
const SUMMARIES_LIMIT = 500;

/** People's C2, C3, C4 and C35, with this service's own token and the gym in the header. */
@Injectable()
export class PeopleClient {
  constructor(
    private readonly caller: PeerCaller,
    private readonly tokens: ServiceTokenClient,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  /** C2: the client's status, or null when People does not know them in this gym. 503 when People cannot answer. */
  async clientStatus(tenantId: string, clientId: string): Promise<string | null> {
    const a = await this.caller.get('people', `${this.base()}/internal/v1/clients/${encodeURIComponent(clientId)}/summary`, await this.headers(tenantId));
    if (a.status === 404) return null;
    const summary = a.status === 200 ? readAs(PersonSummaryDto, a.body) : undefined;
    if (!summary?.status) throw ApiError.dependencyUnavailable();
    return summary.status;
  }

  /** C4: the staff member exists in this gym and is active, else `422 leader-not-active`. */
  async activeLeader(tenantId: string, staffId: string): Promise<void> {
    const a = await this.caller.get('people', `${this.base()}/internal/v1/staff/${encodeURIComponent(staffId)}/active`, await this.headers(tenantId));
    if (a.status === 200 && readAs(StaffActiveDto, a.body)?.active === true) return;
    if (a.status === 200 || a.status === 404) {
      throw ApiError.unprocessable('leader-not-active', 'The leader does not exist in this gym or is not active');
    }
    throw ApiError.dependencyUnavailable();
  }

  /**
   * C3: display names by id, for lists. Empty maps when People cannot answer -
   * a list still renders, with null names (R-1008). Never throws.
   */
  async names(tenantId: string, ids: { clientIds?: string[]; staffIds?: string[] }): Promise<Names> {
    const clients = new Map<string, string>();
    const staff = new Map<string, string>();
    const clientIds = [...new Set(ids.clientIds ?? [])];
    const staffIds = [...new Set(ids.staffIds ?? [])];
    try {
      // ponytail: one request per 500 ids, sequential; a list page never asks for more than one.
      for (let i = 0; i < clientIds.length + staffIds.length; i += SUMMARIES_LIMIT) {
        const all = [...clientIds.map((id) => ['c', id] as const), ...staffIds.map((id) => ['s', id] as const)].slice(i, i + SUMMARIES_LIMIT);
        const a = await this.caller.post('people', `${this.base()}/internal/v1/people/summaries`, await this.headers(tenantId), {
          clientIds: all.filter(([k]) => k === 'c').map(([, id]) => id),
          staffIds: all.filter(([k]) => k === 's').map(([, id]) => id),
        });
        const page = a.status === 200 ? readAs(BulkSummariesDto, a.body) : undefined;
        for (const c of page?.clients ?? []) if (c.clientId && c.displayName) clients.set(c.clientId, c.displayName);
        for (const s of page?.staff ?? []) if (s.staffId && s.displayName) staff.set(s.staffId, s.displayName);
      }
    } catch {
      // Names are decoration: the list answers without them.
    }
    return { clients, staff };
  }

  /**
   * C35: where to email a client and how to greet them. `null` when People does
   * not know the client; `email` null when they have none. 503 when People cannot answer.
   */
  async clientAddress(tenantId: string, clientId: string): Promise<ClientAddress | null> {
    const a = await this.caller.get('people', `${this.base()}/internal/v1/clients/${encodeURIComponent(clientId)}/email`, await this.headers(tenantId));
    if (a.status === 404) return null;
    const body = a.status === 200 ? readAs(ClientEmailDto, a.body) : undefined;
    if (!body) throw ApiError.dependencyUnavailable();
    return { email: body.email ?? null, displayName: body.displayName ?? null };
  }

  private async headers(tenantId: string): Promise<Record<string, string>> {
    return { authorization: `Bearer ${await this.tokens.token('people')}`, 'X-Virtue-Tenant-Id': tenantId };
  }

  private base(): string {
    return this.config.get('PEOPLE_BASE_URL', { infer: true });
  }
}
