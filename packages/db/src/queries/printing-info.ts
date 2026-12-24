import type { CardPrintingInfo } from "@pokedojo/logic";

import { derivePrintingIdentity, sectionForCategory, setReleaseDateForSetId } from "@pokedojo/logic";

import type { CardSearchResult } from "./card-search.js";

/** Shared mapping from a card-search document to its physical printing info. */
export function toPrintingInfo(card: CardSearchResult): CardPrintingInfo {
  const identity = derivePrintingIdentity({
    liveCode: card.liveCode,
    localId: card.localId,
    name: card.name,
    sectionType: sectionForCategory(card.category) ?? "Pokémon",
  });
  return {
    addable: identity.addable,
    collectorNumber: identity.ref?.collectorNumber ?? null,
    liveCode: identity.ref?.setCode ?? null,
    ref: identity.ref,
    setReleaseDate: setReleaseDateForSetId(card.setId),
    ...(identity.reason === undefined ? {} : { unaddableReason: identity.reason }),
  };
}
