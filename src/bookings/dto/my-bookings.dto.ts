import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { CURSOR } from '../../common/validators/patterns';

export class MyBookingsDto {
  @IsOptional() @IsIn(['upcoming', 'past']) scope?: 'upcoming' | 'past';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsString() @Matches(CURSOR) cursor?: string;
}
