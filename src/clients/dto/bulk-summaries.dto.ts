import { Type } from 'class-transformer';
import { IsArray, IsOptional, ValidateNested } from 'class-validator';
import { SummaryRowDto } from './summary-row.dto';

/** People's C3 answer. */
export class BulkSummariesDto {
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => SummaryRowDto) clients?: SummaryRowDto[];
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => SummaryRowDto) staff?: SummaryRowDto[];
}
