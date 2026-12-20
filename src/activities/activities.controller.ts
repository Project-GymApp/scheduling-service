import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { etag, ifMatch } from '../common/concurrency';
import { RequiresPermission } from '../common/decorators/requires-permission.decorator';
import type { AuthenticatedRequest } from '../common/interfaces/session.interface';
import { ActivitiesService } from './activities.service';
import { CreateActivityDto } from './dto/create-activity.dto';
import { ListActivitiesDto } from './dto/list-activities.dto';
import { UpdateActivityDto } from './dto/update-activity.dto';
import type { ActivityView } from './interfaces/activity-view.interface';

/** Reading the list is open to whoever schedules, reads the timetable, or writes plans (a plan names included activities). */
const READERS = ['activities.write', 'sessions.write', 'sessions.read', 'sessions.read.own', 'plans.write'];

@Controller('api/v1/activities')
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  @Get()
  @RequiresPermission(...READERS)
  list(@Query() q: ListActivitiesDto, @Req() req: AuthenticatedRequest) {
    return this.activities.list(req.auth, q);
  }

  @Get(':id')
  @RequiresPermission(...READERS)
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return tagged(res, await this.activities.get(req.auth, id));
  }

  @Post()
  @RequiresPermission('activities.write')
  async create(@Body() dto: CreateActivityDto, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return tagged(res, await this.activities.create(req.auth, dto));
  }

  @Patch(':id')
  @RequiresPermission('activities.write')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateActivityDto,
    @Headers('if-match') match: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.activities.update(req.auth, id, ifMatch(match), dto));
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequiresPermission('activities.write')
  async archive(@Param('id', ParseUUIDPipe) id: string, @Headers('if-match') match: string | undefined, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return tagged(res, await this.activities.setStatus(req.auth, id, ifMatch(match), 'ARCHIVED'));
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @RequiresPermission('activities.write')
  async reactivate(@Param('id', ParseUUIDPipe) id: string, @Headers('if-match') match: string | undefined, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return tagged(res, await this.activities.setStatus(req.auth, id, ifMatch(match), 'ACTIVE'));
  }
}

function tagged<T extends ActivityView>(res: Response, a: T): T {
  res.setHeader('ETag', etag(a.version));
  return a;
}
