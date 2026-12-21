import { IsUUID } from 'class-validator';

/** `people.client.deactivated`: the client whose places ahead are freed (FR-030). */
export class ClientDeactivatedPayloadDto {
  @IsUUID('loose') clientId!: string;
}
