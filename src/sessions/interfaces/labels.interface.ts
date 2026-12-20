/** Display names for a list, read at read time (R-1008). A missing id shows as null. */
export interface Labels {
  branch(id: string): string | null;
  staff(id: string): string | null;
  client(id: string): string | null;
}
