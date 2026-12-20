/** Display names by id; an id missing from a map has no name to show. */
export interface Names {
  readonly clients: ReadonlyMap<string, string>;
  readonly staff: ReadonlyMap<string, string>;
}
