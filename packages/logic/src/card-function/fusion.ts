import type { SearchTilt } from "./types.js";

export interface FusionWeights {
  readonly dense: number;
  readonly sparse: number;
  readonly structured: number;
  readonly usage: number;
}

export interface ModalityScores {
  readonly dense?: number;
  readonly sparse?: number;
  readonly structured?: number;
  readonly usage?: number;
}

export const DEFAULT_WEIGHTS: FusionWeights = {
  dense: 0.4,
  sparse: 0.2,
  structured: 0.3,
  usage: 0.1,
};

const TILT_MULTIPLIER = 1.5;

/** Weighted average over the modalities that are present (missing modalities are excluded). */
export function fuseScore(s: ModalityScores, weights: FusionWeights): number {
  let score = 0;
  let total = 0;
  if (s.dense !== undefined) { score += weights.dense * s.dense; total += weights.dense; }
  if (s.sparse !== undefined) { score += weights.sparse * s.sparse; total += weights.sparse; }
  if (s.structured !== undefined) { score += weights.structured * s.structured; total += weights.structured; }
  if (s.usage !== undefined) { score += weights.usage * s.usage; total += weights.usage; }
  return total === 0 ? 0 : score / total;
}

export function weightsForTilt(tilt: SearchTilt, base: FusionWeights = DEFAULT_WEIGHTS): FusionWeights {
  switch (tilt) {
    case "dense": return { ...base, dense: base.dense * TILT_MULTIPLIER };
    case "none": return base;
    case "sparse": return { ...base, sparse: base.sparse * TILT_MULTIPLIER };
    case "structured": return { ...base, structured: base.structured * TILT_MULTIPLIER };
  }
}
