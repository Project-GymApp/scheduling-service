import { Controller, Get, Param, ParseUUIDPipe, Req } from '@nestjs/common';
import { RequiresServiceScope } from '../common/decorators/requires-service-scope.decorator';
import type { ServiceRequest } from '../common/interfaces/service-request.interface';
import { ActivitiesService } from './activities.service';

/** C34: Catalog checks an activity a plan names. The gym comes in `X-Virtue-Tenant-Id`; another gym's is 404. */
@Controller('internal/v1/activities')
export class ActivitiesInternalController {
  constructor(private readonly activities: ActivitiesService) {}

  @Get(':id')
  @RequiresServiceScope('scheduling:activity-read')
  get(@Param('id', ParseUUIDPipe) id: string, @Req() req: ServiceRequest) {
    return this.activities.summary(req.tenantId!, id);
  }
}
