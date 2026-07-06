/**
 * pickBestPrint — disambiguate same-name card prints by scoring each print's
 * attack + ability effect text against signal tokens extracted from the
 * kata's explanation text.
 *
 * Rationale: many cards share a name in Standard (multiple Miraidons, etc).
 * Auditing "which meta deck uses this card" requires knowing WHICH print the
 * kata is talking about. We use the card text as ground truth — the print
 * whose mechanic best matches the kata description wins.
 *
 * The scoring is intentionally simple (bag-of-tokens overlap on Pokemon-TCG
 * jargon terms). It's a heuristic, not an LLM — but it's transparent, fast,
 * and testable.
 */
import type { ResolvedCard } from "../card-registry/types.js";

/** Result of disambiguation. */
export interface PickBestPrintResult {
  /** Signals from the kata text that matched this print. */
  readonly matchedSignals: readonly string[];
  /** The winning print. */
  readonly print: ResolvedCard;
  /** Number of signal tokens the winning print matched (>= 1 for real wins). */
  readonly score: number;
  /** True when at least one other print scored equally. */
  readonly tie: boolean;
}

/**
 * Pokemon-TCG jargon signal tokens — the vocabulary of card mechanics.
 * Kata explanations naturally use these terms; matching them against card
 * text gives us a signal that a print's mechanic is what the kata describes.
 *
 * Kept lowercase, kept short — this is deliberately not English stopwords or
 * general NLP tokens.
 */
const SIGNAL_TOKENS: readonly string[] = [
  "ability",
  "active",
  "attach",
  "attack",
  "basic",
  "bench",
  "benched",
  "coin",
  "confused",
  "counter",
  "counters",
  "damage",
  "deck",
  "discard",
  "draw",
  "energy",
  "evolution",
  "evolve",
  "flip",
  "hand",
  "heal",
  "knocked",
  "poisoned",
  "prize",
  "resistance",
  "retreat",
  "search",
  "spread",
  "stadium",
  "supporter",
  "trainer",
  "weakness",
];

const SIGNAL_SET = new Set(SIGNAL_TOKENS);

/**
 * Pick the print whose card text best matches the kata's mechanic.
 *
 * - Returns null when the prints list is empty or no print has any signal
 *   overlap (kata may reference a mechanic no current print has → stale).
 * - Returns tie=true when multiple prints tie for the top score (caller
 *   should surface as ambiguous).
 * - With a single print, always returns it (no scoring possible).
 */
export function pickBestPrint(
  kataText: string,
  prints: readonly ResolvedCard[],
): null | PickBestPrintResult {
  if (prints.length === 0) return null;
  if (prints.length === 1) {
    return {
      matchedSignals: [],
      print: prints[0]!,
      score: 0,
      tie: false,
    };
  }

  const kataTokens = extractSignalTokens(kataText);
  if (kataTokens.size === 0) return null;

  let best: null | { matched: Set<string>; print: ResolvedCard; score: number } = null;
  let secondBestScore = -1;

  for (const print of prints) {
    const printTokens = extractPrintTokens(print);
    const matched = new Set<string>();
    for (const t of kataTokens) if (printTokens.has(t)) matched.add(t);

    const score = matched.size;
    if (best === null || score > best.score) {
      secondBestScore = best?.score ?? -1;
      best = { matched, print, score };
    } else if (score > secondBestScore) {
      secondBestScore = score;
    }
  }

  if (best === null || best.score === 0) return null;

  return {
    matchedSignals: Array.from(best.matched).sort(),
    print: best.print,
    score: best.score,
    tie: best.score === secondBestScore,
  };
}

function extractPrintTokens(print: ResolvedCard): Set<string> {
  const chunks: string[] = [];
  if (print.effect) chunks.push(print.effect);
  for (const a of print.attacks ?? []) chunks.push(a.effect, a.name);
  for (const a of print.abilities ?? []) chunks.push(a.effect, a.name);
  return extractSignalTokens(chunks.join(" "));
}

function extractSignalTokens(text: string): Set<string> {
  const out = new Set<string>();
  const words = text.toLowerCase().split(/[^a-z]+/);
  for (const w of words) {
    if (SIGNAL_SET.has(w)) out.add(w);
  }
  return out;
}
