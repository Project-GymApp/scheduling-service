import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiError } from '../common/errors/api-error';
import type { AppConfig } from '../config/app-config';
import { EligibilityDto } from './dto/eligibility.dto';
import { readAs } from './http';
import type { Eligibility } from './interfaces/eligibility.interface';
import { PeerCaller } from './peer-caller.service';
import { ServiceTokenClient } from './service-token.client';

/** Membership & Billing's C33. Fails closed: no readable answer is `503 eligibility-unavailable` (R-1006). */
@Injectable()
export class BillingClient {
  constructor(
    private readonly caller: PeerCaller,
    private readonly tokens: ServiceTokenClient,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  async eligibility(tenantId: string, clientId: string): Promise<Eligibility> {
    let body: EligibilityDto | undefined;
    try {
      const a = await this.caller.get('billing', `${this.config.get('BILLING_BASE_URL', { infer: true })}/internal/v1/clients/${encodeURIComponent(clientId)}/booking-eligibility`, {
        authorization: `Bearer ${await this.tokens.token('billing')}`,
        'X-Virtue-Tenant-Id': tenantId,
      });
      body = a.status === 200 ? readAs(EligibilityDto, a.body) : undefined;
    } catch {
      body = undefined;
    }
    if (!body) throw ApiError.eligibilityUnavailable();
    return {
      active: body.active,
      membershipId: body.membershipId ?? null,
      endDate: body.endDate ? new Date(body.endDate) : null,
      authorizedBranchIds: body.authorizedBranchIds,
      includedActivityIds: body.includedActivityIds,
    };
  }
}
