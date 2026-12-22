export interface Eligibility {
  readonly active: boolean;
  readonly membershipId: string | null;
  readonly endDate: Date | null;
  readonly authorizedBranchIds: readonly string[];
  readonly includedActivityIds: readonly string[];
}
