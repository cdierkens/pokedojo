import type { RulesetRef } from "@pokedojo/types";

import { Data } from "effect";

export type DeckMetadataField = "format" | "ruleset" | "rulesetId" | "rulesetLabel";

export class FormatNotAllowedError extends Data.TaggedError("FormatNotAllowedError")<{
  readonly field: "format";
  readonly format: string;
  readonly message: string;
  readonly ruleset: RulesetRef;
}> {}

export class InvalidFormatWindowError extends Data.TaggedError("InvalidFormatWindowError")<{
  readonly field: "format";
  readonly input: string;
  readonly message: string;
  readonly reason: "invalid-label" | "unknown-set";
}> {}

export class InvalidRulesetError extends Data.TaggedError("InvalidRulesetError")<{
  readonly field: "ruleset" | "rulesetId" | "rulesetLabel";
  readonly message: string;
  readonly reason: "id" | "label";
  readonly value: string;
}> {}
