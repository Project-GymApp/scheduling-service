import { IsUUID } from 'class-validator';

export class BookDto {
  @IsUUID() sessionId!: string;
}
