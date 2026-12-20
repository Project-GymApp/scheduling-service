/**
 * Who acted (001's envelope, 013 R-915): a staff member by id, a client by id,
 * or the service itself (a consumer, the scheduler).
 */
export type Actor = { readonly type: 'STAFF'; readonly staffId: string } | { readonly type: 'CLIENT'; readonly clientId: string } | { readonly type: 'SYSTEM' };
