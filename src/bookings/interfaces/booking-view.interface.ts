import type { Notice } from './notice.interface';

export interface BookingView {
  bookingId: string;
  sessionId: string;
  clientId: string;
  status: 'ACTIVE' | 'CANCELLED_BY_CLIENT' | 'CANCELLED_BY_GYM';
  bookedAt: string;
}

export interface Booked {
  booking: BookingView;
  notice: Notice | null;
}
