import { IsString, MinLength } from 'class-validator';

export class OperatingConfigurationDto {
  @IsString() @MinLength(1) timezone!: string;
}
