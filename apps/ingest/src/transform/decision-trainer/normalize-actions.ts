import { Schema as S } from "effect";

import { GAME_ACTION_KINDS, GAME_EVENT_KINDS, GameEntrySchema } from "@pokedojo/types";

import type { ExtractedAction } from "./schemas.js";

type GameEntry = S.Schema.Type<typeof GameEntrySchema>;

const ALL_VALID_KINDS = new Set<string>([...GAME_ACTION_KINDS, ...GAME_EVENT_KINDS, "UNCLASSIFIED"]);

/**
 * Normalize a single lenient ExtractedAction into a strict GameEntry.
 *
 * - If `kind` is recognized AND meta decodes successfully → returns valid GameEntry
 * - If `kind` is "UNCLASSIFIED" → passes through as-is
 * - Otherwise → returns UNCLASSIFIED with a raw_description summarizing what the LLM said
 */
export function normalizeAction(input: ExtractedAction): GameEntry {
  // Fast path: unknown kind → UNCLASSIFIED
  if (!ALL_VALID_KINDS.has(input.kind)) {
    return {
      kind: "UNCLASSIFIED",
      raw_description: buildRawDescription(input),
    };
  }

  // Explicit UNCLASSIFIED from LLM
  if (input.kind === "UNCLASSIFIED") {
    return {
      kind: "UNCLASSIFIED",
      raw_description: input.raw_description ?? buildRawDescription(input),
    };
  }

  // Try strict decode against the full GameEntrySchema
  const candidate = { kind: input.kind, meta: input.meta ?? {} };
  const decoded = S.decodeUnknownEither(GameEntrySchema)(candidate);

  if (decoded._tag === "Right") {
    return decoded.right;
  }

  // Decode failed (missing/wrong meta fields) → UNCLASSIFIED
  return {
    kind: "UNCLASSIFIED",
    raw_description: buildRawDescription(input),
  };
}

/**
 * Normalize an array of extracted actions.
 */
export function normalizeActions(inputs: readonly ExtractedAction[]): GameEntry[] {
  return inputs.map(normalizeAction);
}

function buildRawDescription(input: ExtractedAction): string {
  const parts = [input.kind];
  if (input.detail) parts.push(input.detail);
  else if (input.raw_description) parts.push(input.raw_description);
  return parts.join(": ");
}
