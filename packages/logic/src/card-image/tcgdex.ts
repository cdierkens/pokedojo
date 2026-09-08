export interface TcgdexCardId {
  readonly localId: string;
  readonly setId: string;
}

/**
 * Parse a loose TCGdex-style card id used by the scenario player / replay
 * machines (e.g. "sv6-092", "swsh12-123", "sv6-92") into canonical parts.
 *
 * The set part is `{letters}{digits}`; the numeric component is zero-padded to
 * 2 digits so "sv6" → "sv06" (TCGdex canonical). Sets whose numeric part is
 * already ≥ 2 digits (e.g. "swsh12") are unchanged.
 */
export function parseTcgdexCardId(cardId: string): TcgdexCardId | null {
  const match = /^([a-z]+)(\d{1,2})-(\d+[A-Z]?)$/i.exec(cardId);
  if (match === null) return null;
  const setGroup = match[1] ?? "";
  const setDigits = (match[2] ?? "").padStart(2, "0");
  return { localId: match[3] ?? "", setId: `${setGroup}${setDigits}` };
}
