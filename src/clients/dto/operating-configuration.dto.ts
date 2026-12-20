import { IsString, MinLength } from 'class-validator';

/** The part of Organization's C6 configuration this service reads. */
export class OperatingConfigurationDto {
  @IsString() @MinLength(1) timezone!: string;
}
