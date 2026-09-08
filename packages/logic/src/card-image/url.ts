import { padLocalId } from "../card-identity/index.js";

/** Object-key padding width for image paths (all Standard-era sets use 3). */
const IMAGE_PADDING_WIDTH = 3;

/** Base URL of the self-hosted card image bucket (public GCS, edge-cached). */
export const CARD_IMAGE_CDN_BASE = "https://storage.googleapis.com/pokemon-496719-card-images";

/**
 * Canonical self-hosted image URL for a card: `{base}/{setId}/{paddedLocalId}.jpg`.
 * `setId` is the TCGdex set id (e.g. "sv08"); `localId` is the collector number.
 */
export function cardImageUrl(setId: string, localId: string): string {
  return `${CARD_IMAGE_CDN_BASE}/${setId}/${padLocalId(localId, IMAGE_PADDING_WIDTH)}.jpg`;
}
