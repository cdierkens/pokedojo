import type { CardReference } from "../card-registry/types.js";
import type { SetCatalogEntry } from "../set-catalog/types.js";

import { padLocalId, splitCardDocId } from "../card-identity/index.js";
import { SET_BY_LIVE_CODE, SET_BY_TCGDEX_ID } from "../set-catalog/lookup.js";
import { parseTcgdexCardId } from "./tcgdex.js";
import { cardImageUrl } from "./url.js";

/** Thumbnail URL for a decklist ref, or null when its live code is not in the catalog. */
export function cardImageUrlFromRef(ref: CardReference): null | string {
  const set = SET_BY_LIVE_CODE.get(ref.setCode);
  return set ? cardImageSrc(set, ref.collectorNumber) : null;
}

/**
 * Image URL for a card doc id (`30th-c-001`, `sv04.5-091`) or a loose
 * TCGdex-style id (`sv6-092`); null when unparsable or not in the catalog.
 */
export function cardImageUrlFromTcgdexId(cardId: string): null | string {
  const canonical = splitCardDocId(cardId);
  if (canonical !== null) {
    const set = SET_BY_TCGDEX_ID.get(canonical.tcgdexSetId);
    if (set) return cardImageSrc(set, canonical.localId);
  }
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
