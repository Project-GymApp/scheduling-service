/** Where to email one client, read from People for one email and never stored. */
export interface ClientAddress {
  readonly email: string | null;
  readonly displayName: string | null;
}
