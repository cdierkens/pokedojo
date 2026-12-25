import type { CardReference, Decklist, DecklistSection } from "@pokedojo/types";

import type { CardFunctionSearchResponse, FacetSpec } from "../card-function/types.js";
import type { PrintingUnaddableReason } from "../decklist/printing.js";
import type { Ruleset } from "../ruleset/ruleset.js";

export type AddPrintingOutcome = "added" | "copy-limit" | "incremented" | "unaddable";

export interface BuilderEntryInput {
  readonly addable: boolean;
  readonly name: string;
  readonly reason?: PrintingUnaddableReason;
  readonly ref: CardReference | null;
  readonly sectionType: DecklistSection["type"] | null;
}

export interface CardBuilderQuery {
  readonly facets?: FacetSpec;
  readonly limit?: number;
  readonly offset?: number;
  readonly ruleset: Ruleset;
  readonly text?: string;
}

export interface CardBuilderSearchResponse extends CardFunctionSearchResponse {
  readonly didYouMean: readonly string[];
  readonly matchKind: "literal" | "near";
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
