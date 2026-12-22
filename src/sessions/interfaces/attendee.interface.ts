export interface Attendee {
  bookingId: string;
  clientId: string;
  clientName: string | null;
  bookedAt: string;
  bookedByType: 'CLIENT' | 'STAFF';
  bookedByStaffName: string | null;
  endedAt?: string;
  endedAs?: 'CLIENT' | 'GYM';
}

export interface Attendees {
  active: Attendee[];
  cancelled: Attendee[];
}
