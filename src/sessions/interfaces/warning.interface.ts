/** One session a write overlaps for the same leader (FR-006a, R-1015). */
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
