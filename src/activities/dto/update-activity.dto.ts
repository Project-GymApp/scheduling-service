import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Trim } from '../../common/validators/trim';

export class UpdateActivityDto {
  @IsOptional() @Trim() @IsString() @MinLength(1) @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @IsOptional() @IsIn(['FREE', 'INCLUDED']) kind?: 'FREE' | 'INCLUDED';
}
