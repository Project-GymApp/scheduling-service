import { IsArray, IsString, IsUUID } from 'class-validator';

export class ShownGymDto {
  @IsUUID('loose') tenantId!: string;
  @IsString() timezone!: string;
  @IsArray() @IsUUID('loose', { each: true }) activeBranchIds!: string[];
}
