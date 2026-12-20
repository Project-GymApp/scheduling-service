import { Type } from 'class-transformer';
import { IsInt, IsUUID, Matches, Max, Min } from 'class-validator';
import { IsLocalDate } from '../../common/validators/local-date';
import { LOCAL_TIME } from '../../common/validators/patterns';

export class ScheduleSessionDto {
  @IsUUID() activityId!: string;
  @IsUUID() branchId!: string;
  @IsLocalDate() localDate!: string;
  @Matches(LOCAL_TIME) startTime!: string;
  @Matches(LOCAL_TIME) endTime!: string;
  @IsUUID() leaderStaffId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(1000) capacity!: number;
}
