/** What a session or series write learned from its peers before the transaction (R-1007, R-1004). */
export interface WriteContext {
  readonly timezone: string;
}
