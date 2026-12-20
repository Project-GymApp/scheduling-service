import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

/** A repeat rule; which fields a kind needs is checked by `ruleOf`, which names the missing one. */
export class RuleDto {
  @IsIn(['WEEKLY', 'MONTHLY_DAY', 'MONTHLY_WEEKDAY']) kind!: 'WEEKLY' | 'MONTHLY_DAY' | 'MONTHLY_WEEKDAY';
  @Type(() => Number) @IsInt() @Min(1) @Max(52) interval!: number;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(7) @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) @Max(7, { each: true }) weekdays?: number[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(31) monthDay?: number;
  @IsOptional() @IsIn([1, 2, 3, 4, -1]) ordinal?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(7) weekday?: number;
}
