import { IsOptional, IsString, IsUUID } from 'class-validator';

/** One row of People's C3 answer; only the id and name are read. */
export class SummaryRowDto {
  @IsOptional() @IsUUID('loose') clientId?: string;
  @IsOptional() @IsUUID('loose') staffId?: string;
  @IsOptional() @IsString() displayName?: string | null;
}
