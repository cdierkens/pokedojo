import type { CardReference, Decklist, DecklistSection } from "@pokedojo/types";

import type { CardFunctionQuery } from "../card-function/types.js";
import type { PrintingUnaddableReason } from "../decklist/printing.js";

export type AddPrintingOutcome = "added" | "copy-limit" | "incremented" | "unaddable";

export interface BuilderEntryInput {
  readonly addable: boolean;
  readonly name: string;
  readonly reason?: PrintingUnaddableReason;
  readonly ref: CardReference | null;
  readonly sectionType: DecklistSection["type"] | null;
}

export type CardBuilderMode = "cards" | "function";

export interface CardBuilderQuery extends CardFunctionQuery {
  readonly mode: CardBuilderMode;
}

export interface CopyViolation {
  readonly count: number;
  readonly limit: number;
  readonly name: string;
}

export interface DeckReadiness {
  readonly copyViolations: readonly CopyViolation[];
  readonly isReady: boolean;
  readonly legality: {
    readonly href: "/toolbelt/deck-check";
    readonly message: string;
    readonly status: "deferred-to-deck-check";
  };
  readonly sectionCounts: Readonly<Record<DecklistSection["type"], number>>;
  readonly total: number;
}

export type PrintingChangeOutcome = "copy-limit" | "incremented" | "not-found";

export type { Decklist };
