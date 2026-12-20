import { Data } from "effect";

import type { DecklistParseError } from "./types.js";

export class InvalidDecklistError extends Data.TaggedError("InvalidDecklistError")<{
  readonly errors: readonly DecklistParseError[];
  readonly message: string;
}> {}
