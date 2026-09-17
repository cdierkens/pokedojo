import type { CardReference } from "../card-registry/types.js";
import type { SetCatalogEntry } from "../set-catalog/types.js";

import { padLocalId } from "../card-identity/index.js";
import { SET_CATALOG } from "../set-catalog/catalog.generated.js";
import { SET_BY_LIVE_CODE, SET_BY_TCGDEX_ID } from "../set-catalog/lookup.js";
import { parseTcgdexCardId } from "./tcgdex.js";
import { cardImageUrl } from "./url.js";

/** Thumbnail URL for a decklist ref, or null when its live code is not in the catalog. */
export function cardImageUrlFromRef(ref: CardReference): null | string {
  const set = SET_BY_LIVE_CODE.get(ref.setCode)
    ?? SET_CATALOG.find((entry) => entry.selfHosted && entry.liveCode === ref.setCode);
  return set ? cardImageSrc(set, ref.collectorNumber) : null;
}

/** Image URL for a TCGdex-style card id (e.g. "sv6-092"), or null when unparsable or not in the catalog. */
export function cardImageUrlFromTcgdexId(cardId: string): null | string {
  const parsed = parseTcgdexCardId(cardId);
  if (parsed === null) return null;
  const set = SET_BY_TCGDEX_ID.get(parsed.setId);
  return set ? cardImageSrc(set, parsed.localId) : null;
}

/**
 * The single image-resolution path for every renderer: self-hosted sets serve
 * from our bucket, everything else falls back to TCGdex. Pure.
 */
function cardImageSrc(set: SetCatalogEntry, localId: string): string {
  return set.selfHosted ? cardImageUrl(set.tcgdexId, localId) : tcgdexImageUrl(set, localId);
}

/**
 * Third-party fallback for sets we do not self-host. `era` is the TCGdex serie
 * id. TCGdex pads numeric ids to each set's own width (swsh12 → 001, xy7 → 7),
 * which is what the catalog's `paddingWidth` records.
 */
function tcgdexImageUrl(set: SetCatalogEntry, localId: string): string {
  return `https://assets.tcgdex.net/en/${set.era}/${set.tcgdexId}/${padLocalId(localId, set.paddingWidth)}/high.webp`;
}
