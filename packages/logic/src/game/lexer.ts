/**
 * Lexer for PTCG Live game logs.
 *
 * `string → Token[]`, one token per source line (blanks included).
 * Classification is coarse — enough for the recursive-descent parser
 * to dispatch on `kind`.
 *
 * Rules (evaluated in order — first match wins):
 *   blank         → line trims to ""
 *   setup-header  → text === "Setup"
 *   turn-header   → text matches /^.+'s Turn$/
 *   decoration    → predicate matches (checkup, damage breakdown,
 *                   coin-toss announcement, "to become the Active
 *                   Pokémon.", "N drawn cards.")
 *   bullet        → text starts with "• " (typographic bullet)
 *   sub           → text starts with "- " OR indented ≥ 1 space
 *   primary       → everything else
 */

import type { Token, TokenKind } from "./tokens.js";

const TURN_HEADER_RE = /^.+['\u2019]s Turn$/;

export function lex(source: string): readonly Token[] {
  const normalized = source.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const tokens: Token[] = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    const lineNumber = i + 1;
    const indent = raw.length - raw.trimStart().length;

    let kind: TokenKind;
    let text: string;

    if (trimmed.length === 0) {
      kind = "blank";
      text = "";
    } else if (trimmed === "Setup") {
      kind = "setup-header";
      text = "Setup";
    } else if (TURN_HEADER_RE.test(trimmed)) {
      kind = "turn-header";
      text = trimmed;
    } else if (isDecoration(trimmed)) {
      kind = "decoration";
      text = trimmed;
    } else if (trimmed.startsWith("\u2022 ") || trimmed.startsWith("• ")) {
      kind = "bullet";
      text = trimmed.slice(2).trim();
    } else if (trimmed.startsWith("- ")) {
      kind = "sub";
      text = trimmed.slice(2).trim();
    } else if (indent > 0) {
      kind = "sub";
      text = trimmed;
    } else {
      kind = "primary";
      text = trimmed;
    }

    tokens.push({ indent, kind, lineNumber, raw, text });
  }

  return tokens;
}

/**
 * True for lines that carry no game-state signal on their own.
 * These are skipped by the parser and don't count against coverage.
 * Ported from the old regex parser (`game-log/parser.ts:isDecoration`).
 */
function isDecoration(text: string): boolean {
  if (text === "Pokémon Checkup") return true;
  if (text === "Damage breakdown:") return true;
  if (/^\d+ drawn cards\.$/.test(text)) return true;
  if (text.endsWith(" won the coin toss.")) return true;
  if (text.endsWith(" to become the Active Pokémon.")) return true;
  return false;
}
