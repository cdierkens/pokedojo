/**
 * Line tokenizer for PTCG Live game logs.
 *
 * Splits raw text into per-turn chunks with typed body lines. This is
 * the structural foundation the per-kind parsers dispatch against —
 * they never see raw text, only tokenized `LineToken`s within a chunk
 * that carries the turn number and actor.
 *
 * Line classification:
 *   - `primary` — top-level lines (no indentation, no bullet)
 *   - `sub`     — indented dash lines: "- Wonder_Squid drew Weedle."
 *   - `bullet`  — bullet lines: "   • Ultra Ball, Slowpoke, Kyurem"
 *
 * Setup gets `turnNumber: 0` and `actor: null`. Subsequent turns are
 * numbered in the order their headers appear.
 */

import { Effect } from "effect";

const TURN_HEADER_RE = /^(.+)'s Turn$/;
const SUB_LINE_RE = /^-\s+(.*)$/;
const BULLET_LINE_RE = /^\s*•\s+(.*)$/;

export type LineKind = "bullet" | "primary" | "sub";

export interface LineToken {
  readonly kind: LineKind;
  readonly lineNumber: number;
  readonly text: string;
}

export interface TurnChunk {
  readonly actor: null | string;
  readonly header: string;
  readonly lines: readonly LineToken[];
  readonly turnNumber: number;
}

export class TokenizeError extends Error {
  readonly _tag = "TokenizeError";
  constructor(message: string) {
    super(message);
    this.name = "TokenizeError";
  }
}

export function tokenize(
  source: string,
): Effect.Effect<readonly TurnChunk[], TokenizeError> {
  return Effect.gen(function* () {
    const normalized = source.replace(/\r\n/g, "\n");
    if (normalized.trim().length === 0) return [];

    const rawLines = normalized.split("\n");
    const chunks: {
      actor: null | string;
      header: string;
      lines: LineToken[];
      turnNumber: number;
    }[] = [];

    let turnCounter = 0;
    let current: (typeof chunks)[number] | null = null;

    for (let i = 0; i < rawLines.length; i++) {
      const raw = rawLines[i];
      const lineNumber = i + 1;
      if (raw.trim().length === 0) continue;

      if (raw === "Setup") {
        current = { actor: null, header: "Setup", lines: [], turnNumber: 0 };
        chunks.push(current);
        continue;
      }

      const turnMatch = TURN_HEADER_RE.exec(raw);
      if (turnMatch) {
        turnCounter += 1;
        current = {
          actor: turnMatch[1],
          header: raw,
          lines: [],
          turnNumber: turnCounter,
        };
        chunks.push(current);
        continue;
      }

      if (current === null) {
        return yield* Effect.fail(
          new TokenizeError(
            `Encountered body line before any turn header (line ${lineNumber}): ${raw}`,
          ),
        );
      }

      const bulletMatch = BULLET_LINE_RE.exec(raw);
      if (bulletMatch) {
        current.lines.push({
          kind: "bullet",
          lineNumber,
          text: bulletMatch[1].trim(),
        });
        continue;
      }

      const subMatch = SUB_LINE_RE.exec(raw.trimStart());
      if (subMatch) {
        current.lines.push({
          kind: "sub",
          lineNumber,
          text: subMatch[1].trim(),
        });
        continue;
      }

      current.lines.push({ kind: "primary", lineNumber, text: raw.trim() });
    }

    return chunks;
  });
}
