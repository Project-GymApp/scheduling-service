export interface SessionView {
  sessionId: string;
  activityId: string;
  activityName: string;
  branchId: string;
  branchName: string | null;
  leaderStaffId: string;
  leaderName: string | null;
  seriesId: string | null;
  localDate: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  booked: number;
  free: number;
  status: 'SCHEDULED' | 'CANCELLED';
  detached: boolean;
  leaderInactive: boolean;
  overlapsLeader: boolean;
  version: number;
}
