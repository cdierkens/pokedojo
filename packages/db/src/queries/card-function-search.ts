import type { CardFunctionQuery, CardFunctionSearchResponse, RulesetNotPopulatedError } from "@pokedojo/logic";

import { Context, Data, Effect } from "effect";

export interface CardFunctionSearch {
  readonly search: (
    query: CardFunctionQuery,
  ) => Effect.Effect<CardFunctionSearchResponse, CardFunctionSearchError | RulesetNotPopulatedError>;
}

export class CardFunctionSearchError extends Data.TaggedError("CardFunctionSearchError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export const CardFunctionSearch = Context.GenericTag<CardFunctionSearch>(
  "@pokedojo/CardFunctionSearch",
);
