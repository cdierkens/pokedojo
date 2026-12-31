import type {
  CardFunctionQuery,
  CardFunctionSearchResponse,
  CardSearchQuotaContext,
  CardSearchQuotaExceededError,
  CardSearchQuotaStoreError,
  RulesetNotPopulatedError,
} from "@pokedojo/logic";

import { Context, Data, Effect } from "effect";

export interface CardFunctionSearch {
  readonly search: (
    query: CardFunctionQuery,
    context: CardSearchQuotaContext,
  ) => Effect.Effect<
    CardFunctionSearchResponse,
    | CardFunctionSearchError
    | CardSearchQuotaExceededError
    | CardSearchQuotaStoreError
    | RulesetNotPopulatedError
  >;
}

export class CardFunctionSearchError extends Data.TaggedError("CardFunctionSearchError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export const CardFunctionSearch = Context.GenericTag<CardFunctionSearch>(
  "@pokedojo/CardFunctionSearch",
);
