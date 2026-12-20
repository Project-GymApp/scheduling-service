import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, Min } from 'class-validator';
import { IsLocalDate } from '../../common/validators/local-date';
import { CURSOR } from '../../common/validators/patterns';
import { QueryBoolean } from '../../common/validators/query-boolean';

export class ListSessionsDto {
  @IsOptional() @IsLocalDate() from?: string;
  @IsOptional() @IsLocalDate() to?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() activityId?: string;
  @IsOptional() @IsUUID() leaderStaffId?: string;
  @IsOptional() @IsIn(['SCHEDULED', 'CANCELLED']) status?: 'SCHEDULED' | 'CANCELLED';
  @IsOptional() @QueryBoolean() @IsBoolean() leaderInactive?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(500) limit?: number;
  @IsOptional() @IsString() @Matches(CURSOR) cursor?: string;
}
