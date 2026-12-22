import { IsOptional, IsString } from 'class-validator';

export class ClientEmailDto {
  @IsOptional() @IsString() email?: string | null;
  @IsOptional() @IsString() displayName?: string | null;
}
