import type { CardFunctionEntry } from "@pokedojo/types";

/**
 * Manual card-function seed — ground truth for the classifier.
 *
 * A curated set of cards whose function classifications are hand-verified.
 * These are authoritative: the classifier's cache-first `classify` returns them
 * as-is, and `reclassify` refuses to overwrite them. The bulk re-classifier
 * skips these docIds.
 *
 * Categories covered: gust (Boss's Orders, Prime Catcher, Counter Catcher,
 * Hariyama), pivot (Switch, Air Balloon, Latias ex), snipe (Dusknoir,
 * Fezandipiti ex), spread (Dragapult ex).
 */

export interface ManualFunctionSeed {
  readonly classifiedBy: "manual";
  readonly entries: readonly CardFunctionEntry[];
}

export const MANUAL_FUNCTION_SEED: ReadonlyMap<string, ManualFunctionSeed> = new Map([
  // Switch — pivot (item)
  ["BST-107", {
    classifiedBy: "manual",
    entries: [
      { confidence: 1, function: "pivot", primary: true, scope: null, source: "item", strength: 0.95, target: "own-pokemon" },
    ],
  }],
  // Counter Catcher — gust (item)
  ["CIN-120", {
    classifiedBy: "manual",
    entries: [
      { confidence: 1, function: "gust", primary: true, scope: "bench-to-active", source: "item", strength: 0.9, target: "opponent-pokemon" },
    ],
  }],
  // Hariyama — gust (ability)
  ["MEG-073", {
    classifiedBy: "manual",
    entries: [
      { confidence: 1, function: "gust", primary: true, scope: "bench-to-active", source: "ability", strength: 0.9, target: "opponent-pokemon" },
    ],
  }],
  // Boss's Orders — gust (supporter)
  ["MEG-114", {
    classifiedBy: "manual",
    entries: [
      { confidence: 1, function: "gust", primary: true, scope: "bench-to-active", source: "supporter", strength: 0.95, target: "opponent-pokemon" },
    ],
  }],
  // Air Balloon — pivot (tool)
  ["MEG-166", {
    classifiedBy: "manual",
    entries: [
      { confidence: 1, function: "pivot", primary: true, scope: null, source: "tool", strength: 0.85, target: "own-pokemon" },
    ],
  }],
  // Dusknoir — snipe (ability)
  ["SFA-020", {
    classifiedBy: "manual",
    entries: [
      { confidence: 1, function: "snipe", primary: true, scope: "counters", source: "ability", strength: 0.9, target: "opponent-pokemon" },
    ],
  }],
  // Fezandipiti ex — draw (ability) + snipe (attack)
  ["SFA-038", {
    classifiedBy: "manual",
    entries: [
      { confidence: 1, function: "draw", primary: true, scope: null, source: "ability", strength: 0.9, target: "cards" },
      { confidence: 1, function: "snipe", primary: false, scope: "damage", source: "attack", strength: 0.7, target: "opponent-bench-pokemon" },
    ],
  }],
  // Latias ex — pivot (ability)
  ["SSP-076", {
    classifiedBy: "manual",
    entries: [
      { confidence: 1, function: "pivot", primary: true, scope: null, source: "ability", strength: 0.9, target: "own-pokemon" },
    ],
  }],
  // Prime Catcher — gust + pivot (item)
  ["TEF-157", {
    classifiedBy: "manual",
    entries: [
      { confidence: 1, function: "gust", primary: true, scope: "bench-to-active", source: "item", strength: 0.95, target: "opponent-pokemon" },
      { confidence: 1, function: "pivot", primary: false, scope: null, source: "item", strength: 0.5, target: "own-pokemon" },
    ],
  }],
  // Dragapult ex — spread (attack)
  ["TWM-130", {
    classifiedBy: "manual",
    entries: [
      { confidence: 1, function: "spread", primary: true, scope: "counters", source: "attack", strength: 0.9, target: "opponent-pokemon" },
    ],
  }],
]);
