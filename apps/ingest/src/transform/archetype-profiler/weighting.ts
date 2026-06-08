/**
 * Weighting functions for archetype profiler.
 *
 * Placement: 1/log2(p+1) — rewards top finishes (1st=1.0, 8th=0.315)
 * Recency: 2^(-days/halfLife) — exponential decay toward 0 over time
 */

/**
 * Compute combined weight for a decklist.
 */
export function combinedWeight(placement: number, daysSinceTournament: number, halfLife: number): number {
  return placementWeight(placement) * recencyWeight(daysSinceTournament, halfLife);
}

/**
 * Compute days between two dates (ISO strings or Date objects).
 */
export function daysBetween(from: Date | string, to: Date | string): number {
  const fromMs = typeof from === "string" ? new Date(from).getTime() : from.getTime();
  const toMs = typeof to === "string" ? new Date(to).getTime() : to.getTime();
  return Math.max(0, (toMs - fromMs) / (1000 * 60 * 60 * 24));
}

/**
 * Compute placement-based weight.
 * Higher placements → higher weight. 1st place = 1.0.
 *
 * Formula: 1 / log2(placement + 1)
 */
export function placementWeight(placement: number): number {
  if (placement < 1) return 0;
  return 1 / Math.log2(placement + 1);
}

/**
 * Compute recency-based weight.
 * More recent tournaments → higher weight. Today = 1.0.
 *
 * Formula: 2^(-daysSince / halfLife)
 */
export function recencyWeight(daysSinceTournament: number, halfLife: number): number {
  if (daysSinceTournament < 0) return 1;
  if (halfLife <= 0) return 0;
  return Math.pow(2, -daysSinceTournament / halfLife);
}
