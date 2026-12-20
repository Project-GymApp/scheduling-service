import { IsOptional, IsUUID } from 'class-validator';
import { IsLocalDate } from '../../common/validators/local-date';

export class ClientTimetableDto {
  @IsOptional() @IsLocalDate() from?: string;
  @IsOptional() @IsLocalDate() to?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() activityId?: string;
}
