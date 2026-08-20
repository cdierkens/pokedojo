/**
 * CardFunctionQueryParser — LLM query-understanding pass.
 * Turns free text into { functions, attributes, freeTextForVector, tilt }.
 */
import type { ParsedCardFunctionQuery } from "@pokedojo/logic";

import { Context, Data, Effect } from "effect";

export interface CardFunctionQueryParser {
  readonly parse: (text: string) => Effect.Effect<ParsedCardFunctionQuery, CardFunctionParseError>;
}

export class CardFunctionParseError extends Data.TaggedError("CardFunctionParseError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export const CardFunctionQueryParser = Context.GenericTag<CardFunctionQueryParser>(
  "@pokedojo/CardFunctionQueryParser",
);
