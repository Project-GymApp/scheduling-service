import type { Rule } from './recurrence.interface';

export interface SeriesView {
  seriesId: string;
  activityId: string;
  branchId: string;
  rule: Rule;
  startTime: string;
  endTime: string;
  leaderStaffId: string;
  capacity: number;
  firstDate: string;
  lastDate: string | null;
  timezone: string;
  generatedThrough: string;
  status: 'ACTIVE' | 'ENDED';
  previousSeriesId: string | null;
  version: number;
}
