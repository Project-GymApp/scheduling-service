import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Trim } from '../../common/validators/trim';

/** `PAID` is not a kind (001 D6): refused as any unknown value is, with `400`. */
export class CreateActivityDto {
  @Trim() @IsString() @MinLength(1) @MaxLength(80) name!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsIn(['FREE', 'INCLUDED']) kind!: 'FREE' | 'INCLUDED';
}
