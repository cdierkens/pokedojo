import type { FormatWindowDoc } from "@pokedojo/types";
import type { Effect, Option } from "effect";

import { Context } from "effect";

import type { FirestoreInfraError } from "./errors.js";

/** Reads the ingest-owned current set window for a ruleset. */
export interface FormatWindowQueries {
  readonly getCurrent: (
    rulesetId: string,
  ) => Effect.Effect<Option.Option<FormatWindowDoc>, FirestoreInfraError>;
}

export const FormatWindowQueries = Context.GenericTag<FormatWindowQueries>(
  "@pokedojo/FormatWindowQueries",
);
