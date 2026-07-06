/**
 * Card Registry Types
 *
 * Canonical representations for card references, set information,
 * and resolved card data used across the legality system.
 */

/** A single ability on a Pokémon card */
export interface CardAbility {
  readonly effect: string;
  readonly name: string;
}

/** A single attack on a Pokémon card */
export interface CardAttack {
  /** Effect text ("does 30 damage to each Benched Pokémon…"). Empty for vanilla attacks. */
  readonly effect: string;
  readonly name: string;
}

/** Error when a card reference cannot be found in the registry */
export interface CardNotFoundError {
  readonly _tag: "CardNotFoundError";
  readonly message: string;
  readonly ref: CardReference;
}

/** A reference to a card using TCG Live format (e.g., "SSP 76") */
export interface CardReference {
  /** Collector number within the set (e.g., 76, 123) */
  readonly collectorNumber: number;
  /** Set code from TCG Live (e.g., "SSP", "TEF", "ASC") */
  readonly setCode: string;
}

/** Union of all card registry errors */
export type CardRegistryError = CardNotFoundError | SetNotFoundError;

/** Legality status for a single card */
export interface LegalityStatus {
  readonly expanded: boolean;
  readonly standard: boolean;
}

/** A fully resolved card with all metadata needed for legality checks */
export interface ResolvedCard {
  /** Abilities (may be empty). */
  readonly abilities?: readonly CardAbility[];
  /** Attacks (may be empty for Trainers/Energy). */
  readonly attacks?: readonly CardAttack[];
  /** Rules/effect text (Trainer cards, Energy cards). */
  readonly effect?: string;
  /** Legality in each format */
  readonly legality: LegalityStatus;
  /** Card name as printed */
  readonly name: string;
  /** Canonical reference (set code + collector number) */
  readonly ref: CardReference;
  /** Regulation mark (e.g., "G", "H") — may be absent for older cards */
  readonly regulationMark?: string;
  /** Set info */
  readonly set: SetInfo;
  /** Card supertype */
  readonly supertype: "Energy" | "Pokémon" | "Trainer";
}

/** Set information from the TCGdex registry */
export interface SetInfo {
  /** Official TCG Live abbreviation (e.g., "SSP") */
  readonly liveCode: string;
  /** Full set name (e.g., "Surging Sparks") */
  readonly name: string;
  /** Release date (ISO 8601) */
  readonly releaseDate: string;
  /** TCGdex internal ID (e.g., "sv08") */
  readonly tcgdexId: string;
}

/** Error when a set code cannot be mapped */
export interface SetNotFoundError {
  readonly _tag: "SetNotFoundError";
  readonly message: string;
  readonly setCode: string;
}
