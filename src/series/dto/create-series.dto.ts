import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Matches, Max, Min, ValidateNested } from 'class-validator';
import { IsLocalDate } from '../../common/validators/local-date';
import { LOCAL_TIME } from '../../common/validators/patterns';
import { RuleDto } from './rule.dto';

export class CreateSeriesDto {
  @IsUUID() activityId!: string;
  @IsUUID() branchId!: string;
  @ValidateNested() @Type(() => RuleDto) rule!: RuleDto;
  @Matches(LOCAL_TIME) startTime!: string;
  @Matches(LOCAL_TIME) endTime!: string;
  @IsUUID() leaderStaffId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(1000) capacity!: number;
  @IsLocalDate() firstDate!: string;
  @IsOptional() @IsLocalDate() lastDate?: string;
}
