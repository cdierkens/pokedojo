import type { GameLogEntry } from "@pokedojo/types";

/**
 * Structured, parsed representation of a PTCG Live game log.
 *
 * `source` is preserved verbatim so we can re-parse when the parser
 * improves without touching stored data. `unparsedLines` captures any
 * input line the current parser did not recognize — this is expected to
 * shrink as per-kind parsers are added, and is what the UI uses to show
 * "we couldn't parse these" diagnostics.
 */
export interface ParsedGameLog {
  readonly annotatedLog: string;
  readonly entries: readonly GameLogEntry[];
  readonly selfHandle: string;
  readonly source: string;
  readonly unparsedLines: readonly UnparsedLine[];
}

export interface UnparsedLine {
  readonly lineNumber: number;
  readonly raw: string;
}

/**
 * Fatal parse error — reserved for structural failures (empty input,
 * unrecoverable state). Per-line parse gaps are NOT errors; they land
 * in `ParsedGameLog.unparsedLines`.
 */
export class GameLogParseError extends Error {
  readonly _tag = "GameLogParseError";
  constructor(message: string) {
    super(message);
    this.name = "GameLogParseError";
  }
}
