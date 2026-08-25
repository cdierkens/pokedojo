/** The regulation mark at which Standard legality begins (H-on). */
export const STANDARD_REG_MARK = "H";

/**
 * Uppercase and validate a regulation mark. Regulation marks are single
 * uppercase letters ("D".."J"); input is trimmed and uppercased. Returns
 * `undefined` when the input is not a single letter.
 */
export function normalizeRegMark(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim().toUpperCase();
  return /^[A-Z]$/.test(value) ? value : undefined;
}

/** Floor a regulation mark at Standard — never below `STANDARD_REG_MARK`. */
export function regMarkFloor(raw: string | undefined): string {
  const mark = normalizeRegMark(raw) ?? STANDARD_REG_MARK;
  return mark < STANDARD_REG_MARK ? STANDARD_REG_MARK : mark;
}
