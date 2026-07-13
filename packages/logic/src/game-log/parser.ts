/**
 * PTCG Live Game Log Parser
 *
 * Deterministic, LLM-free parser that turns a raw pasted PTCG Live game
 * log into a structured `ParsedGameLog`. Pure function — no I/O, no
 * side effects, safe to call in the browser or server.
 */

import type { GameLogEntry } from "@pokedojo/types";

import { Effect } from "effect";

import type { ParsedGameLog, UnparsedLine } from "./types.js";

import { dispatchChunk } from "./dispatcher.js";
import { tokenize } from "./tokenizer.js";
import { GameLogParseError } from "./types.js";

export function parseGameLog(
  source: string,
  selfHandle: string,
): Effect.Effect<ParsedGameLog, GameLogParseError> {
  return Effect.gen(function* () {
    if (source.trim().length === 0) {
      return yield* Effect.fail(new GameLogParseError("Empty log input"));
    }

    const chunks = yield* tokenize(source).pipe(
      Effect.mapError(
        (cause) =>
          new GameLogParseError(`Tokenizer failed: ${cause.message}`),
      ),
    );

    const entries: GameLogEntry[] = [];
    const unparsedLines: UnparsedLine[] = [];
    // Map raw source line number -> parsed entry (or null when unparsed).
    // Decoration lines / blanks / turn headers are absent from this map
    // and rendered as SKIP in the annotated log.
    const lineDisposition = new Map<number, GameLogEntry | null>();

    for (const chunk of chunks) {
      if (chunk.turnNumber > 0 && chunk.actor !== null) {
        entries.push({
          kind: "TURN_START",
          meta: {},
          player: chunk.actor === selfHandle ? "self" : "opponent",
          turnNumber: chunk.turnNumber,
        });
      }
      const { entries: chunkEntries, trace, unparsedBlocks } = dispatchChunk(
        chunk,
        selfHandle,
      );
      entries.push(...chunkEntries);
      for (const step of trace) {
        lineDisposition.set(step.lineNumber, step.entry);
      }
      for (const block of unparsedBlocks) {
        if (isDecoration(block.line.text)) {
          // Overwrite the null from the trace so annotated log labels
          // it as decoration rather than UNPARSED.
          lineDisposition.delete(block.line.lineNumber);
          continue;
        }
        unparsedLines.push({
          lineNumber: block.line.lineNumber,
          raw: block.line.text,
        });
        entries.push({
          kind: "UNPARSED",
          meta: { raw: block.line.text },
          player: chunk.actor === selfHandle ? "self" : "opponent",
          turnNumber: chunk.turnNumber,
        });
      }
    }

    const annotatedLog = buildAnnotatedLog(source, lineDisposition);

    return { annotatedLog, entries, selfHandle, source, unparsedLines };
  });
}

/**
 * Build a per-line trace of the raw log annotated with what each line
 * parsed to. Format per line:
 *   `NNNN | <raw>    << KIND meta_summary`  (parsed)
 *   `NNNN | <raw>    << UNPARSED`           (matcher gap)
 *   `NNNN | <raw>`                          (decoration / blank / header)
 *
 * Designed for pasting into a fixture / chat when iterating on the
 * parser — the entire log is present so you can see what led up to
 * an unparsed line.
 */
function buildAnnotatedLog(
  source: string,
  disposition: ReadonlyMap<number, GameLogEntry | null>,
): string {
  const lines = source.split("\n");
  const width = String(lines.length).length;
  const rendered = lines.map((raw, i) => {
    const lineNumber = i + 1;
    const prefix = `${String(lineNumber).padStart(width, " ")} | ${raw}`;
    if (!disposition.has(lineNumber)) return prefix;
    const entry = disposition.get(lineNumber);
    if (entry === null || entry === undefined) return `${prefix}    << UNPARSED`;
    const metaSummary = summarizeMeta(entry.meta);
    const suffix = metaSummary.length > 0
      ? `${entry.kind} ${metaSummary}`
      : entry.kind;
    return `${prefix}    << ${suffix}`;
  });
  return rendered.join("\n");
}

function formatMetaValue(v: unknown): string {
  if (typeof v === "string") return v.length > 40 ? `${v.slice(0, 37)}…` : v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) {
    if (v.length === 0) return "[]";
    if (v.length <= 3) return `[${v.map(formatMetaValue).join(",")}]`;
    return `[${String(v.length)} items]`;
  }
  return JSON.stringify(v);
}

/**
 * True if a line is header/decoration with no game state signal.
 * Dropped from `unparsedLines` so coverage metrics reflect real
 * matcher gaps rather than tokenizer noise.
 */
function isDecoration(text: string): boolean {
  if (text === "Setup") return true;
  if (text === "Pokémon Checkup") return true;
  if (/^\S+?['’]s Turn$/.test(text)) return true;
  if (text === "Damage breakdown:") return true;
  // Redundant "N drawn cards." sub-header under OPENING_HAND_DRAW.
  if (/^\d+ drawn cards\.$/.test(text)) return true;
  // Coin toss winner announcement is implicit in COIN_FLIP + TURN_ORDER_CHOICE.
  if (text.endsWith(" won the coin toss.")) return true;
  // "X was switched with Y to become the Active Pokémon." is always
  // followed by a "Y is now in the Active Spot." line that triggers
  // PROMOTE, so the switch line itself carries no unique signal.
  if (text.endsWith(" to become the Active Pokémon.")) return true;
  return false;
}

function summarizeMeta(meta: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(meta)) {
    if (v === undefined || v === null || v === "") continue;
    parts.push(`${k}=${formatMetaValue(v)}`);
  }
  return parts.join(" ");
}
