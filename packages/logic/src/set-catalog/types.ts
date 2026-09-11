/**
 * One row of the committed set catalog. Mirrors a Firestore `sets` document
 * plus `selfHosted`, which is derived from the image coverage report.
 */
export interface SetCatalogEntry {
  /** Number of cards in the set. */
  readonly cardCount: number;
  /** Set era (e.g. "sv", "me", "swsh"). */
  readonly era: string;
  /** TCG Live set code (e.g. "SSP"). */
  readonly liveCode: string;
  /** Full set name (e.g. "Surging Sparks"). */
  readonly name: string;
  /** Zero-pad width for numeric collector numbers in this set's docIds. */
  readonly paddingWidth: number;
  /** ISO release date, or null when unknown. */
  readonly releaseDate: null | string;
  /** True when the set's card images are served from our own CDN. */
  readonly selfHosted: boolean;
  /** TCGdex set id (e.g. "sv08"). */
  readonly tcgdexId: string;
}
