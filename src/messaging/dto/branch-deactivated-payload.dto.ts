import { IsUUID } from 'class-validator';

export class BranchDeactivatedPayloadDto {
  @IsUUID('loose') branchId!: string;
}
