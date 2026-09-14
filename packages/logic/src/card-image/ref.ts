import type { CardReference } from "../card-registry/types.js";

import { SET_BY_LIVE_CODE } from "../set-catalog/lookup.js";
import { cardImageUrl } from "./url.js";

/**
 * Canonical thumbnail URL for a card ref, or null when the set is not self-hosted
 * (legacy) or unknown. Set identity and hosting come from the generated set
 * catalog. Pure — no side effects, no fetch.
 */
export function cardImageUrlFromRef(ref: CardReference): null | string {
  const set = SET_BY_LIVE_CODE.get(ref.setCode);
  if (!set?.selfHosted) return null;
  return cardImageUrl(set.tcgdexId, ref.collectorNumber);
}
