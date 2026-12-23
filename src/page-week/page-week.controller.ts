import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { OrganizationClient } from '../clients/organization.client';
import { GymSessionGuard } from '../common/guards/gym-session.guard';
import type { GymRequest } from '../common/interfaces/gym-request.interface';
import { PageWeekService } from './page-week.service';

@Controller('api/v1/page-week')
@UseGuards(GymSessionGuard)
export class PageWeekController {
  constructor(
    private readonly organization: OrganizationClient,
    private readonly week: PageWeekService,
  ) {}

  @Get()
  async list(@Req() req: GymRequest) {
    const { tenantId, token } = req.gym!;
    const [timezone, openBranchIds] = await Promise.all([
      this.organization.timezoneForAnySession(token),
      this.organization.activeBranchIds(tenantId),
    ]);
    return this.week.list(tenantId, timezone, openBranchIds);
  }
}
