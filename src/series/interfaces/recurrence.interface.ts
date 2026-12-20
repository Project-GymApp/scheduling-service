/** A series' repeat rule (contracts/staff-api.md); weekdays ISO, Monday 1 to Sunday 7. */
export type Rule =
  | { readonly kind: 'WEEKLY'; readonly interval: number; readonly weekdays: readonly number[] }
  | { readonly kind: 'MONTHLY_DAY'; readonly interval: number; readonly monthDay: number }
  | { readonly kind: 'MONTHLY_WEEKDAY'; readonly interval: number; readonly ordinal: number; readonly weekday: number };

/** A rule anchored on its first date, bounded by its last (inclusive, null for open). Dates `YYYY-MM-DD`. */
export interface Recurrence {
  readonly rule: Rule;
  readonly firstDate: string;
  readonly lastDate: string | null;
}
