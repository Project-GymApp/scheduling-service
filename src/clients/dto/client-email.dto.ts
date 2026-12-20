import { IsOptional, IsString } from 'class-validator';

/** People's C35 answer; the address is used once, for one email, and never stored. */
export class ClientEmailDto {
  @IsOptional() @IsString() email?: string | null;
  @IsOptional() @IsString() displayName?: string | null;
}
