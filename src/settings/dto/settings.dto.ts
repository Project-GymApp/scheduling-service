import { IsInt, Max, Min } from 'class-validator';

export class SettingsDto {
  /** How many days ahead a place can be booked (FR-020). */
  @IsInt() @Min(1) @Max(60) bookingHorizonDays!: number;
}
