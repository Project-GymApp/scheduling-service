import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { etag } from '../common/concurrency';
import { RequiresPermission } from '../common/decorators/requires-permission.decorator';
import type { AuthenticatedRequest } from '../common/interfaces/session.interface';
import { ListSessionsDto } from './dto/list-sessions.dto';
import { ScheduleSessionDto } from './dto/schedule-session.dto';
import { SessionsService } from './sessions.service';

/** Reading needs `sessions.read` or `sessions.read.own` (the latter filtered to own sessions); writing `sessions.write`. */
@Controller('api/v1/sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get()
  @RequiresPermission('sessions.read', 'sessions.read.own', 'sessions.write')
  list(@Query() q: ListSessionsDto, @Req() req: AuthenticatedRequest) {
    return this.sessions.list(req.auth, q);
  }

  @Get(':id')
  @RequiresPermission('sessions.read', 'sessions.read.own', 'sessions.write')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    const session = await this.sessions.get(req.auth, id);
    res.setHeader('ETag', etag(session.version));
    return session;
  }

  @Post()
  @RequiresPermission('sessions.write')
  async schedule(@Body() dto: ScheduleSessionDto, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    const answer = await this.sessions.schedule(req.auth, dto);
    res.setHeader('ETag', etag(answer.session.version));
    return { ...answer.session, warnings: answer.warnings };
  }
}
