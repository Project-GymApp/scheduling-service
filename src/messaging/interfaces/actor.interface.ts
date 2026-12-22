export type Actor = { readonly type: 'STAFF'; readonly staffId: string } | { readonly type: 'CLIENT'; readonly clientId: string } | { readonly type: 'SYSTEM' };
