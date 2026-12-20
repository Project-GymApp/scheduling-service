import { IsLocalDate } from '../../common/validators/local-date';

export class EndSeriesDto {
  @IsLocalDate() lastDate!: string;
}
