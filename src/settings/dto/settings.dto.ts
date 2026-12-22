import { IsInt, Max, Min } from 'class-validator';

export class SettingsDto {
  @IsInt() @Min(1) @Max(60) bookingHorizonDays!: number;
}
