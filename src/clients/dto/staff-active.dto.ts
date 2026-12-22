import { IsBoolean } from 'class-validator';

export class StaffActiveDto {
  @IsBoolean() active!: boolean;
}
