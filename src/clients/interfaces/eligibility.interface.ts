/** Billing's C33 answer: the client's active membership, as far as booking needs it. */
export interface Eligibility {
  readonly active: boolean;
  readonly membershipId: string | null;
  readonly endDate: Date | null;
  readonly authorizedBranchIds: readonly string[];
  readonly includedActivityIds: readonly string[];
}
