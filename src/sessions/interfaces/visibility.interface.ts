/** Which sessions a staff member may see (R-1010): all of them, only those they lead, or none. */
export type Visibility = { readonly kind: 'all' } | { readonly kind: 'own'; readonly staffId: string } | { readonly kind: 'none' };
