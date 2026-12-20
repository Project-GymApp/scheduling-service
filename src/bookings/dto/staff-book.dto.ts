import { IsUUID } from 'class-validator';

export class StaffBookDto {
  @IsUUID() clientId!: string;
}
