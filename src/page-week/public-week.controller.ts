import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { OrganizationClient } from '../clients/organization.client';
import { PublicReadLimitGuard } from '../common/guards/public-read-limit.guard';
import { PageWeekService } from './page-week.service';

@Controller('public/v1/gyms/:slug/week')
@UseGuards(PublicReadLimitGuard)
export class PublicWeekController {
  constructor(
    private readonly organization: OrganizationClient,
    private readonly week: PageWeekService,
  ) {}

  @Get()
  async list(@Param('slug') slug: string) {
    const gym = await this.organization.shownGym(slug);
    return this.week.list(gym.tenantId, gym.timezone, gym.activeBranchIds);
  }
}
