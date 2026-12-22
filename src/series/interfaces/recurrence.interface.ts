export type Rule =
  | { readonly kind: 'WEEKLY'; readonly interval: number; readonly weekdays: readonly number[] }
  | { readonly kind: 'MONTHLY_DAY'; readonly interval: number; readonly monthDay: number }
  | { readonly kind: 'MONTHLY_WEEKDAY'; readonly interval: number; readonly ordinal: number; readonly weekday: number };

export interface Recurrence {
  readonly rule: Rule;
  readonly firstDate: string;
  readonly lastDate: string | null;
}
