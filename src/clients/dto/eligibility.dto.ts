import { IsArray, IsBoolean, IsISO8601, IsOptional, IsUUID } from 'class-validator';

export class EligibilityDto {
  @IsBoolean() active!: boolean;
  @IsOptional() @IsUUID('loose') membershipId?: string | null;
  @IsOptional() @IsISO8601() endDate?: string | null;
  @IsArray() @IsUUID('loose', { each: true }) authorizedBranchIds!: string[];
  @IsArray() @IsUUID('loose', { each: true }) includedActivityIds!: string[];
}
