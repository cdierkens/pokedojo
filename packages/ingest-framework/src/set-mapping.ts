/**
 * Mapping between TCG Live set codes and TCGdex set IDs.
 * This is the authoritative source for set code translation.
 */

/** Map from TCG Live set code → TCGdex set ID */
export const LIVE_TO_TCGDEX: Record<string, string> = {
  ASC: "me02.5",
  ASR: "swsh10",
  BRS: "swsh09",
  BST: "swsh05",
  CRE: "swsh06",
  CRZ: "swsh12.5",
  DAA: "swsh03",
  DSR: "sv10",
  EVS: "swsh07",
  FST: "swsh08",
  JTG: "sv09",
  LOR: "swsh11",
  MEE: "mee",
  MEG: "me01",
  MEP: "mep",
  MEW: "sv03.5",
  OBF: "sv03",
  PAF: "sv04.5",
  PAL: "sv02",
  PAR: "sv04",
  POR: "me03",
  PR: "svp",
  PRE: "sv08.5",
  RCL: "swsh02",
  SCR: "sv07",
  SFA: "sv06.5",
  SIT: "swsh12",
  SSH: "swsh01",
  SSP: "sv08",
  SVALT: "sve",
  SVE: "sve",
  SVI: "sv01",
  SVP: "svp",
  TEF: "sv05",
  TWM: "sv06",
  VIV: "swsh04",
};

/** Reverse map from TCGdex set ID → TCG Live set code */
export const TCGDEX_TO_LIVE: Record<string, string> = Object.fromEntries(
  Object.entries(LIVE_TO_TCGDEX)
    // Skip aliases (SVALT → SVE both map to "sve")
    .filter(([code]) => code !== "SVALT" && code !== "PR")
    .map(([code, id]) => [id, code])
);

/**
 * Sets that use zero-padded collector numbers in TCGdex.
 * SV era + SWSH9-12 + Crown Zenith + Mega Evolution era.
 */
export const ZERO_PADDED_SETS = new Set([
  // Mega Evolution era (all padded)
  "me01",
  "me02.5",
  "me03",
  "mee",
  "mep",
  // Scarlet & Violet era (all padded)
  "sv01",
  "sv02",
  "sv03",
  "sv03.5",
  "sv04",
  "sv04.5",
  "sv05",
  "sv06",
  "sv06.5",
  "sv07",
  "sv08",
  "sv08.5",
  "sv09",
  "sv10",
  "sve",
  "svp",
  // SWSH 9-12 + Crown Zenith (padded)
  "swsh09",
  "swsh10",
  "swsh11",
  "swsh12",
  "swsh12.5",
]);

/**
 * Build a canonical PokeDojo doc ID from Live set code + collector number.
 * Format: "{LIVE_CODE}-{collectorNumber}" e.g., "SSP-76"
 */
export function buildCardDocId(
  liveSetCode: string,
  collectorNumber: number
): string {
  return `${liveSetCode}-${collectorNumber}`;
}

/**
 * Build the TCGdex card ID for a given set + collector number.
 * Handles zero-padding based on set era.
 */
export function buildTcgdexCardId(
  tcgdexSetId: string,
  collectorNumber: number
): string {
  const numStr = ZERO_PADDED_SETS.has(tcgdexSetId)
    ? String(collectorNumber).padStart(3, "0")
    : String(collectorNumber);
  return `${tcgdexSetId}-${numStr}`;
}
