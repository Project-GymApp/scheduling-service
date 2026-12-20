import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, Min } from 'class-validator';
import { CURSOR } from '../../common/validators/patterns';

export class ListSeriesDto {
  @IsOptional() @IsUUID() activityId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsIn(['ACTIVE', 'ENDED']) status?: 'ACTIVE' | 'ENDED';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @IsOptional() @IsString() @Matches(CURSOR) cursor?: string;
}
