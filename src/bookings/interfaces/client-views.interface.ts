import type { Notice } from './notice.interface';

/** A session as a client's timetable shows it (contracts/client-api.md). */
export interface TimetableItem {
  sessionId: string;
  activityId: string;
  activityName: string;
  kind: 'FREE' | 'INCLUDED';
  branchId: string;
  branchName: string | null;
  leaderName: string | null;
  localDate: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  free: number;
  booked: boolean;
  canBook: boolean | null;
  reason: null | 'full' | 'activity-not-included' | 'already-booked' | 'eligibility-unavailable';
  notice: Notice | null;
}

export interface Timetable {
  horizonDays: number;
  membership: { endDate: string } | null;
  reason?: 'no-active-membership';
  items: TimetableItem[];
}

/** One of the client's bookings, upcoming or past. */
export interface MyBooking {
  bookingId: string;
  status: 'ACTIVE' | 'CANCELLED_BY_CLIENT' | 'CANCELLED_BY_GYM';
  sessionId: string;
  activityName: string;
  branchName: string | null;
  leaderName: string | null;
  localDate: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  sessionStatus: 'SCHEDULED' | 'CANCELLED';
  endedAs: null | 'CLIENT' | 'GYM';
  notice?: Notice | null;
}
