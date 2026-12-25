import type { CardFace } from "@pokedojo/logic";

import type { CardSearchResult } from "./card-search.js";

/** Project a search result into its physical card face. */
export function toCardFace(card: CardSearchResult): CardFace {
  return {
    abilities: card.abilities,
    attacks: card.attacks,
    effect: card.effect,
    energyType: card.energyType,
    evolveFrom: card.evolveFrom,
    hp: card.hp,
    image: card.image,
    localId: card.localId,
    name: card.name,
    rarity: card.rarity,
    regulationMark: card.regulationMark,
    resistances: card.resistances,
    retreat: card.retreat,
    setId: card.setId,
    setName: card.setName,
    stage: card.stage,
    subtypes: card.subtypes,
    suffix: card.suffix,
    trainerType: card.trainerType,
    types: card.types,
    weaknesses: card.weaknesses,
  };
}
