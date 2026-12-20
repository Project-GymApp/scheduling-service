/** One booking on a session's attendee list (US4-3); names null when People did not answer. */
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
