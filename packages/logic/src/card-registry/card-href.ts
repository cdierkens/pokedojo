import type { CardReference } from "./types.js";

import { splitCardDocId } from "../card-identity/doc-id.js";
import { SET_BY_LIVE_CODE } from "../set-catalog/lookup.js";

export interface CardHrefInput {
  readonly docId?: string;
  readonly ref: CardReference;
  readonly tcgdexSetId?: string;
}

/**
 * Card page path. Live-addressable cards get `/cards/{LIVE}/{n}`; cards in a
 * companion set that shares its Live code (or an uncatalogued set) get the
 * doc-id form `/cards/{tcgdexSetId}/{localId}`, which the route resolves via
 * getByDocId. Effect-free for render paths.
 */
export function cardHref(card: CardHrefInput): string {
  const live = `/cards/${card.ref.setCode}/${card.ref.collectorNumber}`;
  if (card.docId === undefined) return live;
  const split = splitCardDocId(card.docId);
  if (split === null) return live;
  const addressable = SET_BY_LIVE_CODE.get(card.ref.setCode);
  const setId = card.tcgdexSetId ?? split.tcgdexSetId;
  if (addressable?.tcgdexId === setId) return live;
  return `/cards/${split.tcgdexSetId}/${split.localId}`;
}
