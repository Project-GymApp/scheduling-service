import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiError } from '../common/errors/api-error';
import type { AppConfig } from '../config/app-config';
import { BranchDto } from './dto/branch.dto';
import { BranchPageDto } from './dto/branch-page.dto';
import { OperatingConfigurationDto } from './dto/operating-configuration.dto';
import { TenantIdentityDto } from './dto/tenant-identity.dto';
import { readAs } from './http';
import { PeerCaller } from './peer-caller.service';
import { ServiceTokenClient } from './service-token.client';

/**
 * Organization's branches and configuration, with the staff session forwarded -
 * the credential Organization accepts there, and where it takes the gym from -
 * and the gym's name, with this service's own token.
 */
@Injectable()
export class OrganizationClient {
  constructor(
    private readonly caller: PeerCaller,
    private readonly tokens: ServiceTokenClient,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  /** Active in this gym, else `422 branch-not-active`. */
  async activeBranch(branchId: string, sessionToken: string): Promise<void> {
    const a = await this.caller.get('organization', `${this.base()}/internal/v1/branches/${encodeURIComponent(branchId)}`, {
      authorization: `Bearer ${sessionToken}`,
    });
    if (a.status !== 200 || readAs(BranchDto, a.body)?.status !== 'ACTIVE') {
      throw ApiError.unprocessable('branch-not-active', 'The branch does not exist in this gym or is not active');
    }
  }

  /** C6: the gym's IANA timezone, which every wall-clock time here is in (R-1004). */
  async timezone(sessionToken: string): Promise<string> {
    const a = await this.caller.get('organization', `${this.base()}/internal/v1/configuration`, { authorization: `Bearer ${sessionToken}` });
    const config = a.status === 200 ? readAs(OperatingConfigurationDto, a.body) : undefined;
    if (!config) throw ApiError.dependencyUnavailable();
    return config.timezone;
  }

  /** C18: the gym's display name for an email, or null. Never throws. */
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

  /**
   * C23: the gym's branch names by id, for lists and emails. Empty when
   * Organization cannot answer - names show as null (R-1008); never throws.
   * ponytail: first 200 branches only; page through if a gym ever has more.
   */
  async branchNames(tenantId: string): Promise<Map<string, string>> {
    try {
      const a = await this.caller.get('organization', `${this.base()}/internal/v1/branches?limit=200`, {
        authorization: `Bearer ${await this.tokens.token('organization')}`,
        'x-virtue-tenant-id': tenantId,
      });
      const page = a.status === 200 ? readAs(BranchPageDto, a.body) : undefined;
      return new Map((page?.items ?? []).map((b) => [b.branchId, b.name]));
    } catch {
      return new Map();
    }
  }

  private base(): string {
    return this.config.get('ORGANIZATION_BASE_URL', { infer: true });
  }
}
