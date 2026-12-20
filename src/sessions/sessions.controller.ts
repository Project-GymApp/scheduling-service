import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { etag, ifMatch } from '../common/concurrency';
import { RequiresPermission } from '../common/decorators/requires-permission.decorator';
import type { AuthenticatedRequest } from '../common/interfaces/session.interface';
import { ChangeSessionDto } from './dto/change-session.dto';
import { ListSessionsDto } from './dto/list-sessions.dto';
import { ScheduleSessionDto } from './dto/schedule-session.dto';
import { SessionsService } from './sessions.service';

/** Reading needs `sessions.read` or `sessions.read.own` (the latter sees only the sessions it leads); writing `sessions.write`. */
@Controller('api/v1/sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get()
  @RequiresPermission('sessions.read', 'sessions.read.own')
  list(@Query() q: ListSessionsDto, @Req() req: AuthenticatedRequest) {
    return this.sessions.list(req.auth, q);
  }

  @Get(':id')
  @RequiresPermission('sessions.read', 'sessions.read.own')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    const session = await this.sessions.get(req.auth, id);
    res.setHeader('ETag', etag(session.version));
    return session;
  }

  @Get(':id/bookings')
  @RequiresPermission('sessions.read', 'sessions.read.own')
  attendees(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest) {
    return this.sessions.attendees(req.auth, id);
  }

  @Post()
  @RequiresPermission('sessions.write')
  async schedule(@Body() dto: ScheduleSessionDto, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    const answer = await this.sessions.schedule(req.auth, dto);
    res.setHeader('ETag', etag(answer.session.version));
    return { ...answer.session, warnings: answer.warnings };
  }

  @Patch(':id')
  @RequiresPermission('sessions.write')
  async change(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeSessionDto,
    @Headers('if-match') match: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const answer = await this.sessions.change(req.auth, id, ifMatch(match), dto);
    res.setHeader('ETag', etag(answer.session.version));
    return { ...answer.session, warnings: answer.warnings };
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequiresPermission('sessions.write')
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Headers('if-match') match: string | undefined, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    const session = await this.sessions.cancel(req.auth, id, ifMatch(match));
    res.setHeader('ETag', etag(session.version));
    return session;
  }
}
