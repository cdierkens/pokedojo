export type CollectionScope = 'scoped' | 'shared';

export const COLLECTION_SCOPES: Record<string, CollectionScope> = {
  belts: 'scoped',
  glossary: 'scoped',
  katas: 'scoped',
  scenarios: 'scoped',
  user_belt_progress: 'scoped',
  user_progress: 'scoped',
  waitlist: 'scoped',
};

export function isScoped(collectionName: string): boolean {
  return COLLECTION_SCOPES[collectionName] === 'scoped';
}
