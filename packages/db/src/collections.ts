export type CollectionScope = 'scoped' | 'shared';

export const COLLECTION_SCOPES: Record<string, CollectionScope> = {
  glossary: 'scoped',
  scenarios: 'scoped',
  user_progress: 'scoped',
  waitlist: 'scoped',
};

export function isScoped(collectionName: string): boolean {
  return COLLECTION_SCOPES[collectionName] === 'scoped';
}
