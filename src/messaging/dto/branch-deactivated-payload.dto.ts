import { IsUUID } from 'class-validator';

/** `organization.branch.deactivated`: the branch that closed (FR-030). */
export class BranchDeactivatedPayloadDto {
  @IsUUID('loose') branchId!: string;
}
