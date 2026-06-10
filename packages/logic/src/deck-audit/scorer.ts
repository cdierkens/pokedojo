/**
 * Axis Scorer — computes 7-axis radar scores from a decklist and card role map.
 *
 * Pure function, no side effects. Keyed by card ID (set-number).
 */
import type { ParsedDecklist } from "../decklist/types.js";
import type { AxisId, CardRoleEntry, RadarScore } from "./types.js";

import { buildCardIdMap } from "./normalizer.js";

/** Axis metadata: display labels, benchmarks, and academy links */
export const AXIS_CONFIG: ReadonlyMap<
  AxisId,
  { benchmark: number; label: string; link: string }
> = new Map([
  ["consistency-setup", { benchmark: 70, label: "Consistency & Setup", link: "/academy/build/consistency-and-setup" }],
  ["disruption-control", { benchmark: 50, label: "Disruption & Control", link: "/academy/build/disruption-and-control" }],
  ["draw-search", { benchmark: 80, label: "Draw & Search", link: "/academy/build/draw-and-search" }],
  ["energy-accel", { benchmark: 40, label: "Energy & Acceleration", link: "/academy/build/energy-and-acceleration" }],
  ["gust-targeting", { benchmark: 35, label: "Gusting & Prize Targeting", link: "/academy/build/gusting-and-prize-targeting" }],
  ["recovery-tech", { benchmark: 30, label: "Recovery & Tech", link: "/academy/build/recovery-and-tech" }],
  ["switching-mobility", { benchmark: 30, label: "Switching & Mobility", link: "/academy/build/switching-and-mobility" }],
]);

/** Map of card ID → role entries, provided by the classifier */
export type CardRoleMap = ReadonlyMap<string, readonly CardRoleEntry[]>;

interface ScoringContext {
  readonly cardCounts: ReadonlyMap<string, number>;
  readonly cardNames: ReadonlyMap<string, string>;
  readonly decklist: ParsedDecklist;
  readonly roleMap: CardRoleMap;
}

/**
 * Score a decklist across 7 strategic axes.
 * roleMap must be keyed by card ID (set-number or energy-type).
 */
export function scoreDeck(
  decklist: ParsedDecklist,
  roleMap: CardRoleMap,
): readonly RadarScore[] {
  const { cardCounts, cardNames } = buildCardIdMap(decklist.sections);
  const ctx: ScoringContext = { cardCounts, cardNames, decklist, roleMap };

  const scores: RadarScore[] = [];

  for (const [axisId, config] of AXIS_CONFIG) {
    const { rawScore, topContributors } = computeRawScore(ctx, axisId);

    // Apply contextual modifiers for consistency-setup
    const modifier = axisId === "consistency-setup"
      ? computeConsistencyModifier(ctx)
      : 0;

    const adjustedRaw = Math.max(0, rawScore + modifier);
    const normalized = Math.min(10, (adjustedRaw / config.benchmark) * 10);

    scores.push({
      academyLink: config.link,
      axis: axisId,
      label: config.label,
      rawScore: adjustedRaw,
      score: Math.round(normalized * 10) / 10,
      topContributors: topContributors.slice(0, 3),
    });
  }

  return scores;
}

/**
 * Compute contextual modifiers for the consistency-setup axis.
 * Rewards high density of strong setup cards.
 */
function computeConsistencyModifier(ctx: ScoringContext): number {
  let setupCardCount = 0;

  for (const [cardIdKey, copies] of ctx.cardCounts) {
    const roles = ctx.roleMap.get(cardIdKey);
    if (!roles) continue;
    const setupRole = roles.find((r) => r.axis === "consistency-setup" && r.strength >= 7);
    if (setupRole) {
      setupCardCount += copies;
    }
  }

  // 10+ high-strength setup cards = bonus (strong investment in reliability)
  return setupCardCount >= 10 ? 5 : 0;
}

/**
 * Compute raw score for a single axis by summing (copies × strength) for all cards.
 * Returns display names (not IDs) as top contributors.
 */
function computeRawScore(
  ctx: ScoringContext,
  axis: AxisId,
): { rawScore: number; topContributors: string[] } {
  const contributions: { name: string; value: number }[] = [];

  for (const [cardIdKey, copies] of ctx.cardCounts) {
    const roles = ctx.roleMap.get(cardIdKey);
    if (!roles) continue;

    const roleForAxis = roles.find((r) => r.axis === axis);
    if (!roleForAxis) continue;

    const displayName = ctx.cardNames.get(cardIdKey) ?? cardIdKey;
    contributions.push({
      name: displayName,
      value: copies * roleForAxis.strength,
    });
  }

  contributions.sort((a, b) => b.value - a.value);

  return {
    rawScore: contributions.reduce((sum, c) => sum + c.value, 0),
    topContributors: contributions.map((c) => c.name),
  };
}
