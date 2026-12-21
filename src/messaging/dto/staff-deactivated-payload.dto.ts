import { IsUUID } from 'class-validator';

/** `people.staff.deactivated`: the employee who can no longer lead (FR-030). */
export class StaffDeactivatedPayloadDto {
  @IsUUID('loose') staffId!: string;
}
