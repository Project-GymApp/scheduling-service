import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiError } from '../common/errors/api-error';
import type { AppConfig } from '../config/app-config';
import { BranchDto } from './dto/branch.dto';
import { BranchPageDto } from './dto/branch-page.dto';
import type { BranchRowDto } from './dto/branch-row.dto';
import { OperatingConfigurationDto } from './dto/operating-configuration.dto';
import { ShownGymDto } from './dto/shown-gym.dto';
import { TenantIdentityDto } from './dto/tenant-identity.dto';
import { readAs } from './http';
import { PeerCaller } from './peer-caller.service';
import { ServiceTokenClient } from './service-token.client';

const SLUG = /^[A-Za-z0-9-]{1,63}$/;

@Injectable()
export class OrganizationClient {
  constructor(
    private readonly caller: PeerCaller,
    private readonly tokens: ServiceTokenClient,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  async activeBranch(branchId: string, sessionToken: string): Promise<void> {
    const a = await this.caller.get('organization', `${this.base()}/internal/v1/branches/${encodeURIComponent(branchId)}`, {
      authorization: `Bearer ${sessionToken}`,
    });
    if (a.status !== 200 || readAs(BranchDto, a.body)?.status !== 'ACTIVE') {
      throw ApiError.unprocessable('branch-not-active', 'The branch does not exist in this gym or is not active');
    }
  }

  timezone(sessionToken: string): Promise<string> {
    return this.timezoneAt('/internal/v1/configuration', sessionToken);
  }

  timezoneForAnySession(sessionToken: string): Promise<string> {
    return this.timezoneAt('/api/v1/tenant/context', sessionToken);
  }

  async shownGym(slug: string): Promise<ShownGymDto> {
    const a = SLUG.test(slug)
      ? await this.caller.get('organization', `${this.base()}/internal/v1/tenants/by-slug/${slug}/page`, {
          authorization: `Bearer ${await this.tokens.token('organization')}`,
        })
      : { status: 404, body: {} };
    if (a.status === 404) throw new ApiError(404, 'page-not-found', 'Page not found');
    const gym = a.status === 200 ? readAs(ShownGymDto, a.body) : undefined;
    if (!gym) throw ApiError.dependencyUnavailable();
    return gym;
  }

  private async timezoneAt(path: string, sessionToken: string): Promise<string> {
    const a = await this.caller.get('organization', `${this.base()}${path}`, { authorization: `Bearer ${sessionToken}` });
    const config = a.status === 200 ? readAs(OperatingConfigurationDto, a.body) : undefined;
    if (!config) throw ApiError.dependencyUnavailable();
    return config.timezone;
  }

  async gymName(tenantId: string): Promise<string | null> {
    try {
      const a = await this.caller.get('organization', `${this.base()}/internal/v1/tenants/${encodeURIComponent(tenantId)}/identity`, {
        authorization: `Bearer ${await this.tokens.token('organization')}`,
      });
      return a.status === 200 ? (readAs(TenantIdentityDto, a.body)?.name ?? null) : null;
    } catch {
      return null;
    }
  }

  async branchNames(tenantId: string): Promise<Map<string, string>> {
    try {
      return new Map((await this.branches(tenantId)).map((b) => [b.branchId, b.name]));
    } catch {
      return new Map();
    }
  }

  async activeBranchIds(tenantId: string): Promise<string[]> {
    return (await this.branches(tenantId)).filter((b) => b.status === 'ACTIVE').map((b) => b.branchId);
  }

  private async branches(tenantId: string): Promise<BranchRowDto[]> {
    const rows: BranchRowDto[] = [];
    let cursor: string | null | undefined;
    do {
      const query = new URLSearchParams({ limit: '200', ...(cursor ? { cursor } : {}) });
      const a = await this.caller.get('organization', `${this.base()}/internal/v1/branches?${query}`, {
        authorization: `Bearer ${await this.tokens.token('organization')}`,
        'x-virtue-tenant-id': tenantId,
      });
      const page = a.status === 200 ? readAs(BranchPageDto, a.body) : undefined;
      if (!page) throw ApiError.dependencyUnavailable();
      rows.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    return rows;
  }

  private base(): string {
    return this.config.get('ORGANIZATION_BASE_URL', { infer: true });
  }
}
