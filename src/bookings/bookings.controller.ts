import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { RequiresPermission } from '../common/decorators/requires-permission.decorator';
import type { AuthenticatedRequest } from '../common/interfaces/session.interface';
import { findVisible } from '../sessions/sessions.service';
import { BookingsService } from './bookings.service';
import { ClientViewsService } from './client-views.service';
import { MyBookingsDto } from './dto/my-bookings.dto';
import { StaffBookDto } from './dto/staff-book.dto';

/**
 * The front desk books and cancels for a client (FR-021): the client path's
 * rules, on sessions the caller may see - a `.own` holder only those they lead.
 */
@Controller('api/v1')
export class BookingsController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly views: ClientViewsService,
  ) {}

  @Post('sessions/:id/bookings')
  @RequiresPermission('bookings.write')
  book(@Param('id', ParseUUIDPipe) sessionId: string, @Body() dto: StaffBookDto, @Req() req: AuthenticatedRequest) {
    const { auth } = req;
    return this.bookings.book(auth.tenantId, sessionId, dto.clientId, { type: 'STAFF', staffId: auth.staffId }, (em: EntityManager, id: string) => findVisible(em, auth, id));
  }

  @Post('bookings/:id/cancel')
  @HttpCode(200)
  @RequiresPermission('bookings.write')
  cancel(@Param('id', ParseUUIDPipe) bookingId: string, @Req() req: AuthenticatedRequest) {
    const { auth } = req;
    return this.bookings.cancel(auth.tenantId, bookingId, { type: 'STAFF', staffId: auth.staffId }, {
      visible: (em, id) => findVisible(em, auth, id).catch(() => null),
    });
  }

  @Get('clients/:clientId/bookings')
  @RequiresPermission('bookings.write')
  list(@Param('clientId', ParseUUIDPipe) clientId: string, @Query() q: MyBookingsDto, @Req() req: AuthenticatedRequest) {
    return this.views.bookings({ tenantId: req.auth.tenantId, clientId }, q);
  }
}
