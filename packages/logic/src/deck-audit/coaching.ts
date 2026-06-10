/**
 * Coaching Engine — generates strategic feedback from radar scores.
 *
 * Operates PURELY on axis scores. No card names, no card-level metadata.
 * The classifier handles all "what does this card do" knowledge.
 * This engine reads the shape and explains what it means strategically.
 */
import type { AxisId, CoachingNote, RadarScore } from "./types.js";

type ScoreMap = ReadonlyMap<AxisId, number>;

interface TradeOffRule {
  /** The axis that's low */
  readonly axis: AxisId;
  /** Explanation when the trade-off makes sense */
  readonly coherentText: string;
  /** When a low score on this axis is strategically coherent */
  readonly compensatedBy: (scores: ScoreMap) => boolean;
  /** Explanation when the low score is a real gap */
  readonly gapText: string;
}

const LOW_THRESHOLD = 3;
const HIGH_THRESHOLD = 7;

/**
 * Trade-off rules: when is a low score on axis X acceptable?
 * Each rule expresses a strategic relationship between axes.
 */
const TRADE_OFF_RULES: readonly TradeOffRule[] = [
  {
    axis: "switching-mobility",
    coherentText:
      "Low switching works when you can recover resources or re-accelerate after retreating manually.",
    compensatedBy: (scores) =>
      (scores.get("recovery-tech") ?? 0) >= 5 ||
      (scores.get("energy-accel") ?? 0) >= 5,
    gapText:
      "Low switching without recovery or acceleration means getting stuck Active could cost you the game.",
  },
  {
    axis: "disruption-control",
    coherentText:
      "No disruption is fine — your deck wins through raw speed and consistency rather than slowing the opponent.",
    compensatedBy: (scores) =>
      (scores.get("consistency-setup") ?? 0) >= 6 &&
      (scores.get("draw-search") ?? 0) >= 6,
    gapText:
      "Without disruption or a fast setup engine, opponents can execute their game plan uncontested.",
  },
  {
    axis: "recovery-tech",
    coherentText:
      "Minimal recovery is fine for a deck that either wins fast or slows the opponent enough to not need resources back.",
    compensatedBy: (scores) =>
      (scores.get("consistency-setup") ?? 0) >= 7 ||
      (scores.get("disruption-control") ?? 0) >= 6,
    gapText:
      "Without recovery, once key resources are discarded or prized you have no way to continue executing your strategy.",
  },
  {
    axis: "energy-accel",
    coherentText:
      "No acceleration works when your strategy doesn't require fast energy — either your attacks are cheap or you slow the game down enough to keep pace.",
    compensatedBy: (scores) =>
      (scores.get("disruption-control") ?? 0) >= 5 ||
      (scores.get("consistency-setup") ?? 0) >= 7,
    gapText:
      "Without energy acceleration and without ways to slow the opponent, you'll fall behind in the damage race.",
  },
  {
    axis: "draw-search",
    coherentText: "",
    compensatedBy: () => false, // Low draw is essentially never acceptable
    gapText:
      "Your draw and search is thin — you'll have turns where you can't find what you need. Almost every competitive deck invests heavily here.",
  },
  {
    axis: "gust-targeting",
    coherentText:
      "Low gusting is fine when your disruption strategy doesn't rely on choosing specific targets — you control the game through hand/resource denial instead.",
    compensatedBy: (scores) =>
      (scores.get("disruption-control") ?? 0) >= 7,
    gapText:
      "Without gust effects, you can only knock out what your opponent puts in front of you. This gives them full control over the prize trade.",
  },
];

/**
 * Generate coaching notes from radar scores.
 * No card-level knowledge — operates purely on the axis shape.
 */
export function generateCoaching(
  radarScores: readonly RadarScore[],
): readonly CoachingNote[] {
  const notes: CoachingNote[] = [];
  const scoreMap = new Map<AxisId, number>();

  for (const s of radarScores) {
    scoreMap.set(s.axis, s.score);
  }

  // Identify the deck's identity (top axes)
  const sorted = [...radarScores].sort((a, b) => b.score - a.score);
  const strengths = sorted.filter((s) => s.score >= HIGH_THRESHOLD);

  // Strength note: what this deck IS
  if (strengths.length > 0) {
    const axisNames = strengths.map((s) => s.label).join(" and ");
    notes.push({
      relatedAxes: strengths.map((s) => s.axis),
      text: `Your deck's identity: strong ${axisNames}. That's a clear strategic direction.`,
      type: "strength",
    });
  }

  // Trade-off analysis for each low axis
  for (const rule of TRADE_OFF_RULES) {
    const score = scoreMap.get(rule.axis) ?? 0;
    if (score >= LOW_THRESHOLD) continue;

    const isCompensated = rule.compensatedBy(scoreMap);

    if (isCompensated && rule.coherentText) {
      notes.push({
        relatedAxes: [rule.axis],
        text: rule.coherentText,
        type: "trade-off",
      });
    } else {
      notes.push({
        relatedAxes: [rule.axis],
        text: rule.gapText,
        type: "suggestion",
      });
    }
  }

  // Balance note: if ALL axes are moderate (4-6), the deck lacks identity
  const allModerate = radarScores.every((s) => s.score >= 3 && s.score <= 6);
  if (allModerate) {
    notes.push({
      relatedAxes: [],
      text: "Your deck is balanced across all axes but doesn't spike in any one area. Competitive decks usually commit heavily to 2-3 strategic pillars and accept trade-offs elsewhere.",
      type: "suggestion",
    });
  }

  return notes;
}
