import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Matches, Max, Min, ValidateNested } from 'class-validator';
import { IsLocalDate } from '../../common/validators/local-date';
import { LOCAL_TIME } from '../../common/validators/patterns';
import { RuleDto } from './rule.dto';

/** A series change from `fromDate` (R-1011); branch and activity are fixed, so not fields. */
export class ChangeSeriesDto {
  @IsLocalDate() fromDate!: string;
  @IsOptional() @ValidateNested() @Type(() => RuleDto) rule?: RuleDto;
  @IsOptional() @Matches(LOCAL_TIME) startTime?: string;
  @IsOptional() @Matches(LOCAL_TIME) endTime?: string;
  @IsOptional() @IsUUID() leaderStaffId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) capacity?: number;
  @IsOptional() @IsLocalDate() lastDate?: string;
}
