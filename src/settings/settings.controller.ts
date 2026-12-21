import { Body, Controller, Get, Headers, Put, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { etag, ifMatch } from '../common/concurrency';
import { RequiresPermission } from '../common/decorators/requires-permission.decorator';
import type { AuthenticatedRequest } from '../common/interfaces/session.interface';
import { SettingsDto } from './dto/settings.dto';
import type { SettingsView } from './interfaces/settings-view.interface';
import { SettingsService } from './settings.service';

/** The gym's scheduling settings: any scheduling permission reads, `sessions.write` changes. */
@Controller('api/v1/scheduling/settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @RequiresPermission('sessions.read', 'sessions.read.own', 'sessions.write', 'bookings.write', 'activities.write')
  async get(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return answer(res, await this.settings.get(req.auth.tenantId));
  }

  @Put()
  @RequiresPermission('sessions.write')
  async put(@Body() dto: SettingsDto, @Headers('if-match') match: string | undefined, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return answer(res, await this.settings.put(req.auth.tenantId, ifMatch(match), dto.bookingHorizonDays));
  }
}

function answer(res: Response, { bookingHorizonDays, version }: SettingsView): { bookingHorizonDays: number } {
  res.setHeader('ETag', etag(version));
  return { bookingHorizonDays };
}
