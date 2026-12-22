import { ValidateBy } from 'class-validator';
import { LOCAL_DATE } from './patterns';

export const IsLocalDate = () =>
  ValidateBy({
    name: 'isLocalDate',
    validator: {
      validate: (v) => typeof v === 'string' && LOCAL_DATE.test(v) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v),
      defaultMessage: () => '$property must be a date YYYY-MM-DD',
    },
  });
