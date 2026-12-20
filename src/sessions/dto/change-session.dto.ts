import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import { IsLocalDate } from '../../common/validators/local-date';
import { LOCAL_TIME } from '../../common/validators/patterns';

/** One session's edit (FR-008); branch and activity are not fields, so the pipe refuses them (FR-010). */
export class ChangeSessionDto {
  @IsOptional() @IsLocalDate() localDate?: string;
  @IsOptional() @Matches(LOCAL_TIME) startTime?: string;
  @IsOptional() @Matches(LOCAL_TIME) endTime?: string;
  @IsOptional() @IsUUID() leaderStaffId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) capacity?: number;
}
