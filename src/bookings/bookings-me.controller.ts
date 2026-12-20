import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { ClientSessionGuard } from '../common/guards/client-session.guard';
import type { ClientSession } from '../common/interfaces/client-session.interface';
import { BookingsService } from './bookings.service';
import { ClientViewsService } from './client-views.service';
import { BookDto } from './dto/book.dto';
import { MyBookingsDto } from './dto/my-bookings.dto';

type ClientRequest = Request & { client: ClientSession };

/** The client's own bookings; the client is the session's, never a path or body value (FR-014). */
@Controller('api/v1/me/bookings')
@UseGuards(ClientSessionGuard)
export class BookingsMeController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly views: ClientViewsService,
  ) {}

  @Post()
  book(@Body() dto: BookDto, @Req() req: ClientRequest) {
    const { tenantId, clientId } = req.client;
    return this.bookings.book(tenantId, dto.sessionId, clientId, { type: 'CLIENT', clientId });
  }

  @Post(':bookingId/cancel')
  @HttpCode(200)
  cancel(@Param('bookingId', ParseUUIDPipe) bookingId: string, @Req() req: ClientRequest) {
    const { tenantId, clientId } = req.client;
    return this.bookings.cancel(tenantId, bookingId, { type: 'CLIENT', clientId }, { clientId });
  }

  @Get()
  list(@Query() q: MyBookingsDto, @Req() req: ClientRequest) {
    return this.views.bookings(req.client, q);
  }
}
