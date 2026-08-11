import { Context, Effect } from "effect";

import type { FirestoreInfraError } from "./errors.js";

export interface MatchupBaselineDoc {
  readonly archetype: string;
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly matchCount: number;
  readonly opponentArchetype: string;
  readonly winPct: number;
}

export interface MatchupBaselineQueries {
  readonly listForArchetype: (archetype: string) => Effect.Effect<readonly MatchupBaselineDoc[], FirestoreInfraError>;
}

export const MatchupBaselineQueries = Context.GenericTag<MatchupBaselineQueries>(
  "@pokedojo/MatchupBaselineQueries",
);

export type MatchupBaselineQueryError = FirestoreInfraError;
