import { IsBoolean } from 'class-validator';

/** People's C4 answer; only `active` is read. */
export class StaffActiveDto {
  @IsBoolean() active!: boolean;
}
