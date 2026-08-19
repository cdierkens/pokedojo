/**
 * CardFunctionQueryParser — LLM query-understanding pass.
 * Turns free text into { functions, attributes, freeTextForVector, tilt }.
 */
import type { ParsedCardFunctionQuery } from "@pokedojo/logic";

import { Context, Data, Effect } from "effect";

export class CardFunctionParseError extends Data.TaggedError("CardFunctionParseError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export interface CardFunctionQueryParser {
  readonly parse: (text: string) => Effect.Effect<ParsedCardFunctionQuery, CardFunctionParseError>;
}

export const CardFunctionQueryParser = Context.GenericTag<CardFunctionQueryParser>(
  "@pokedojo/CardFunctionQueryParser",
);
