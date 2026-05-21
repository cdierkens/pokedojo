export type CollectionScope = 'shared' | 'scoped';

export const COLLECTION_SCOPES: Record<string, CollectionScope> = {
  scenarios: 'scoped',
  user_progress: 'scoped',
  waitlist: 'scoped',
};

export function isScoped(collectionName: string): boolean {
  return COLLECTION_SCOPES[collectionName] === 'scoped';
}
