/** Booked, but the membership ends before the session (FR-016a): renew to attend. */
export interface Notice {
  type: 'membership-ends-before-session';
  endDate: string;
}
