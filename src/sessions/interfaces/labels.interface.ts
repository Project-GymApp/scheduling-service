export interface Labels {
  branch(id: string): string | null;
  staff(id: string): string | null;
  client(id: string): string | null;
}
