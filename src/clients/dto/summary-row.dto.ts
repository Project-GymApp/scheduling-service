import { IsOptional, IsString, IsUUID } from 'class-validator';

export class SummaryRowDto {
  @IsOptional() @IsUUID('loose') clientId?: string;
  @IsOptional() @IsUUID('loose') staffId?: string;
  @IsOptional() @IsString() displayName?: string | null;
}
