/**
 * Decklist Types
 *
 * Structures for parsing and representing TCG Live deck exports.
 */

import type { CardReference } from "../card-registry/types.js";

/** A single entry in a decklist (one line) */
export interface DecklistEntry {
  /** Number of copies (1-4 for most cards, up to 60 for basic energy) */
  readonly count: number;
  /** Card name as printed (e.g., "Latias ex", "Basic {G} Energy") */
  readonly name: string;
  /** Card reference (set code + collector number) */
  readonly ref: CardReference;
}

/** Errors that can occur during decklist parsing */
export interface DecklistParseError {
  readonly _tag: "DecklistParseError";
  /** Line number (1-based) where the error occurred */
  readonly line: number;
  /** Human-readable error description */
  readonly message: string;
  /** The raw text of the problematic line */
  readonly rawLine: string;
}

/** A section of a decklist (Pokémon, Trainer, or Energy) */
export interface DecklistSection {
  /** Declared card count for this section */
  readonly declaredCount: number;
  /** Cards in this section */
  readonly entries: readonly DecklistEntry[];
  /** Section type */
  readonly type: DecklistSectionType;
}

/** Section type in a TCG Live decklist export */
export type DecklistSectionType = "Energy" | "Pokémon" | "Trainer";

/** A fully parsed decklist */
export interface ParsedDecklist {
  /** Computed total (sum of all entry counts) */
  readonly computedTotal: number;
  /** Declared total card count (from footer, if present) */
  readonly declaredTotal?: number;
  /** Diagnostics for unrecognized lines and card lines before a section header */
  readonly errors: readonly DecklistParseError[];
  /** All sections in order */
  readonly sections: readonly DecklistSection[];
}
