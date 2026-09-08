export interface TcgdexCardId {
  readonly localId: string;
  readonly setId: string;
}

/** Set families whose TCGdex ids zero-pad the numeric part to 2 digits (sv01, me02). */
const PADDED_FAMILIES = new Set(["me", "sv"]);

/**
 * Parse a loose TCGdex-style card id used by the scenario player / replay
 * machines into canonical parts: `{setId}-{localId}`.
 *
 * Handles both canonical ids (`sv04.5-091`, `me02.5-158`, `swsh12-123`) and
 * loose ones (`sv6-092`, `sv4.5-091`). The numeric component is zero-padded to
 * 2 digits for the `sv`/`me` families so "sv6" → "sv06"; other families are
 * left as-is ("swsh3.5" stays "swsh3.5"). `.5` special sets and the `b`/`w`
 * split of "sv10.5" are preserved. Returns null for malformed ids.
 */
export function parseTcgdexCardId(cardId: string): null | TcgdexCardId {
  const match = /^([a-z]+)(\d{1,2})(?:\.(\d))?([a-z]?)-(\d+[A-Z]?)$/i.exec(cardId);
  if (match === null) return null;
  const family = (match[1] ?? "").toLowerCase();
  const int = match[2] ?? "";
  const decimal = match[3];
  const split = (match[4] ?? "").toLowerCase();
  const localId = match[5] ?? "";
  const paddedInt = PADDED_FAMILIES.has(family) ? int.padStart(2, "0") : int;
  const setId = `${family}${paddedInt}${decimal === undefined ? "" : `.${decimal}`}${split}`;
  return { localId, setId };
}