export interface OverlappingSession {
  sessionId: string;
  activityName: string;
  branchId: string;
  localDate: string;
  startTime: string;
  endTime: string;
}

export interface Warning {
  type: 'leader-overlap';
  sessions: OverlappingSession[];
}
