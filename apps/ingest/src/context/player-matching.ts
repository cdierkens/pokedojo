/**
 * Player Name Matching — utilities for matching player names across sources.
 *
 * Names appear in many formats across our data:
 * - YouTube titles: "PRESTON RUTLEDGE" (all caps)
 * - Limitless standings: "Andrew Hedrick [US]" (with country suffix)
 * - Pokedata standings: "Andrew H." (abbreviated)
 * - Commentary: "Hedrick" (last name only)
 *
 * Matching strategy (in priority order):
 * 1. Exact match after normalization → "exact"
 * 2. First + last name token match → "first-last"
 * 3. Jaro-Winkler similarity ≥ 0.88 → "fuzzy"
 * 4. Last name only match → "last-only" (weak, excluded from decklist resolution)
 *
 * Jaro-Winkler is the primary fuzzy algorithm (designed for person names,
 * weights prefix matches higher). Levenshtein normalized distance is used
 * as a tiebreaker when multiple candidates have similar Jaro-Winkler scores.
 */

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------

/**
 * Compute Jaro similarity between two strings (0-1).
 * Accounts for character matches and transpositions within a window.
 */
export function jaroSimilarity(s1: string, s2: string): number {
  if (s1 === s2) return 1;
  if (s1.length === 0 || s2.length === 0) return 0;

  const matchWindow = Math.max(0, Math.floor(Math.max(s1.length, s2.length) / 2) - 1);

  const s1Matches = new Array<boolean>(s1.length).fill(false);
  const s2Matches = new Array<boolean>(s2.length).fill(false);

  let matches = 0;
  let transpositions = 0;

  // Find matches
  for (let i = 0; i < s1.length; i++) {
    const start = Math.max(0, i - matchWindow);
    const end = Math.min(i + matchWindow + 1, s2.length);

    for (let j = start; j < end; j++) {
      if (s2Matches[j] || s1[i] !== s2[j]) continue;
      s1Matches[i] = true;
      s2Matches[j] = true;
      matches++;
      break;
    }
  }

  if (matches === 0) return 0;

  // Count transpositions
  let k = 0;
  for (let i = 0; i < s1.length; i++) {
    if (!s1Matches[i]) continue;
    while (!s2Matches[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }

  return (
    (matches / s1.length + matches / s2.length + (matches - transpositions / 2) / matches) / 3
  );
}

/**
 * Compute Jaro-Winkler similarity (0-1).
 * Boosts Jaro score for strings that share a common prefix (up to 4 chars).
 * Designed specifically for person name matching.
 *
 * @param p - Scaling factor for common prefix bonus (default 0.1, max 0.25)
 */
export function jaroWinklerSimilarity(s1: string, s2: string, p = 0.1): number {
  const jaro = jaroSimilarity(s1, s2);

  // Find common prefix length (max 4)
  let prefixLen = 0;
  const maxPrefix = Math.min(4, Math.min(s1.length, s2.length));
  for (let i = 0; i < maxPrefix; i++) {
    if (s1[i] === s2[i]) {
      prefixLen++;
    } else {
      break;
    }
  }

  return jaro + prefixLen * p * (1 - jaro);
}

// ---------------------------------------------------------------------------
// Levenshtein Distance
// ---------------------------------------------------------------------------

/**
 * Compute Levenshtein edit distance between two strings.
 * Uses Wagner-Fischer dynamic programming (O(m*n) time, O(min(m,n)) space).
 */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  // Ensure a is the shorter string for space optimization
  if (a.length > b.length) {
    [a, b] = [b, a];
  }

  const aLen = a.length;
  const bLen = b.length;

  // Single row DP
  let prev = Array.from({ length: aLen + 1 }, (_, i) => i);
  let curr = new Array<number>(aLen + 1);

  for (let j = 1; j <= bLen; j++) {
    curr[0] = j;
    for (let i = 1; i <= aLen; i++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[i] = Math.min(
        curr[i - 1] + 1, // insertion
        prev[i] + 1, // deletion
        prev[i - 1] + cost, // substitution
      );
    }
    [prev, curr] = [curr, prev];
  }

  return prev[aLen];
}

/**
 * Normalized Levenshtein similarity (0-1, where 1 = identical).
 */
export function levenshteinSimilarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshteinDistance(a, b) / maxLen;
}

// ---------------------------------------------------------------------------
// Jaro-Winkler Similarity
// ---------------------------------------------------------------------------

/**
 * Normalize a player name for matching:
 * - Lowercase
 * - Strip country/region suffix like "[US]", "[CA]", "[NL]"
 * - Strip trailing period (abbreviated names)
 * - Collapse multiple spaces
 * - Trim whitespace
 */
export function normalizeName(name: string): string {
  return name
    .replace(/\s*\[.*?\]\s*$/, "") // strip [US], [CA], etc.
    .replace(/\.\s*$/, "") // strip trailing period
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " "); // collapse spaces
}

/**
 * Normalize tournament ID — strips leading zeros from numeric IDs.
 * Video metadata uses "0000203", standings use "203".
 */
export function normalizeTournamentId(id: string): string {
  // Only strip zeros from purely numeric IDs (not hex like "69e4f5f278b359b789d67061")
  if (/^\d+$/.test(id)) {
    const stripped = id.replace(/^0+/, "");
    return stripped || "0";
  }
  return id;
}

// ---------------------------------------------------------------------------
// Thresholds
// ---------------------------------------------------------------------------

/** Jaro-Winkler threshold for fuzzy match acceptance */
const JW_THRESHOLD = 0.88;

// ---------------------------------------------------------------------------
// Matching strategies
// ---------------------------------------------------------------------------

export type MatchConfidence = "exact" | "first-last" | "fuzzy" | "last-only";

/**
 * Find the best matching name from a list of candidates.
 * Uses confidence level as primary sort, then matchScore as tiebreaker.
 * Returns null if no match meets the threshold.
 */
export function findBestMatch<T>(
  candidates: readonly T[],
  getName: (candidate: T) => string,
  targetName: string,
): null | T {
  const confidenceOrder: Record<MatchConfidence, number> = {
    "exact": 4,
    "first-last": 3,
    "fuzzy": 2,
    "last-only": 1,
  };

  let bestMatch: null | T = null;
  let bestConfidenceLevel = 0;
  let bestScore = 0;

  for (const candidate of candidates) {
    const name = getName(candidate);
    const confidence = matchPlayerName(name, targetName);
    if (!confidence) continue;

    const level = confidenceOrder[confidence];
    const score = matchScore(name, targetName);

    // Prefer higher confidence, then higher score as tiebreaker
    if (level > bestConfidenceLevel || (level === bestConfidenceLevel && score > bestScore)) {
      bestMatch = candidate;
      bestConfidenceLevel = level;
      bestScore = score;
    }
  }

  // Only return matches with sufficient confidence (exclude last-only)
  if (bestConfidenceLevel >= confidenceOrder.fuzzy) {
    return bestMatch;
  }

  return null;
}

/**
 * Check if two player names match using multiple strategies:
 * 1. Exact match after normalization → "exact"
 * 2. First + last name token match → "first-last"
 * 3. Jaro-Winkler ≥ 0.88 → "fuzzy"
 * 4. Last name only → "last-only"
 *
 * Returns confidence level or null if no match.
 */
export function matchPlayerName(
  candidateName: string,
  targetName: string,
): MatchConfidence | null {
  const candidate = normalizeName(candidateName);
  const target = normalizeName(targetName);

  if (!candidate || !target) return null;

  // Strategy 1: Exact match after normalization
  if (candidate === target) return "exact";

  const candidateParts = candidate.split(" ");
  const targetParts = target.split(" ");

  // Strategy 2: First + last name match
  if (candidateParts.length >= 2 && targetParts.length >= 2) {
    const candidateFirst = candidateParts[0];
    const candidateLast = candidateParts[candidateParts.length - 1];
    const targetFirst = targetParts[0];
    const targetLast = targetParts[targetParts.length - 1];

    if (candidateFirst === targetFirst && candidateLast === targetLast) {
      return "first-last";
    }
  }

  // Strategy 3: Jaro-Winkler fuzzy match
  const jwScore = jaroWinklerSimilarity(candidate, target);
  if (jwScore >= JW_THRESHOLD) {
    return "fuzzy";
  }

  // Strategy 4: Last name only (single word target matches last name of candidate)
  if (targetParts.length === 1 && candidateParts.length >= 2) {
    const candidateLast = candidateParts[candidateParts.length - 1];
    if (candidateLast === target) return "last-only";
  }
  if (candidateParts.length === 1 && targetParts.length >= 2) {
    const targetLast = targetParts[targetParts.length - 1];
    if (candidate === targetLast) return "last-only";
  }

  return null;
}

/**
 * Get a numeric score for a match (for ranking/tiebreaking).
 * Uses Jaro-Winkler as primary, Levenshtein as tiebreaker.
 */
export function matchScore(candidateName: string, targetName: string): number {
  const candidate = normalizeName(candidateName);
  const target = normalizeName(targetName);

  if (!candidate || !target) return 0;

  const jw = jaroWinklerSimilarity(candidate, target);
  const lev = levenshteinSimilarity(candidate, target);

  // Weighted: 70% Jaro-Winkler, 30% Levenshtein
  return jw * 0.7 + lev * 0.3;
}

/**
 * Simple boolean matcher — returns true for exact, first-last, or fuzzy matches.
 * Excludes "last-only" (too weak for decklist resolution).
 */
export function nameMatches(candidateName: string, targetName: string): boolean {
  const confidence = matchPlayerName(candidateName, targetName);
  return confidence === "exact" || confidence === "first-last" || confidence === "fuzzy";
}
