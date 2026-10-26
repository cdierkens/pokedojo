import type { FormatWindowDoc } from "@pokedojo/types";

import { Effect, Layer, Option } from "effect";

import type { FirestoreInfraError } from "./errors.js";

import { FormatWindowQueries } from "./format-windows.js";

export type FormatWindowLookup = (
  rulesetId: string,
) => Effect.Effect<Option.Option<FormatWindowDoc>, FirestoreInfraError>;

const emptyLookup: FormatWindowLookup = () => Effect.succeed(Option.none());

/** Test double for callers that need the current-window service without Firestore. */
export function makeInMemoryFormatWindowQueries(
  getCurrent: FormatWindowLookup = emptyLookup,
): FormatWindowQueries {
  return { getCurrent };
}

export const InMemoryFormatWindowQueriesLayer = (
  getCurrent: FormatWindowLookup = emptyLookup,
): Layer.Layer<FormatWindowQueries> =>
  Layer.succeed(FormatWindowQueries, makeInMemoryFormatWindowQueries(getCurrent));
