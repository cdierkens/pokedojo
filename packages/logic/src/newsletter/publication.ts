export interface PublishedEditionState {
  readonly publishedAt?: string;
  readonly status?: string;
}

export function isPublishedEdition(edition: PublishedEditionState): boolean {
  return edition.publishedAt !== undefined;
}
