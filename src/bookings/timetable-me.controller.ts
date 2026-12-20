import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { ClientSessionGuard } from '../common/guards/client-session.guard';
import type { ClientSession } from '../common/interfaces/client-session.interface';
import { ClientViewsService } from './client-views.service';
import { ClientTimetableDto } from './dto/client-timetable.dto';

/** What the client may book: the horizon, at the branches the membership authorizes (FR-022). */
@Controller('api/v1/me/timetable')
@UseGuards(ClientSessionGuard)
export class TimetableMeController {
  constructor(private readonly views: ClientViewsService) {}

  @Get()
  timetable(@Query() q: ClientTimetableDto, @Req() req: Request & { client: ClientSession }) {
    return this.views.timetable(req.client, q);
  }
}
