import { Module } from '@nestjs/common';
import { ClientSessionGuard } from '../common/guards/client-session.guard';
import { SessionsModule } from '../sessions/sessions.module';
import { BookingsMeController } from './bookings-me.controller';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';
import { ClientViewsService } from './client-views.service';
import { TimetableMeController } from './timetable-me.controller';

@Module({
  imports: [SessionsModule],
  controllers: [BookingsMeController, BookingsController, TimetableMeController],
  providers: [BookingsService, ClientViewsService, ClientSessionGuard],
  exports: [BookingsService],
})
export class BookingsModule {}
