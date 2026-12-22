export type Visibility = { readonly kind: 'all' } | { readonly kind: 'own'; readonly staffId: string } | { readonly kind: 'none' };
