/** Fallback padding width when a set does not carry an explicit value. */
export const DEFAULT_PADDING_WIDTH = 3;

/**
 * Zero-pad a numeric localId to the set's canonical width. Non-numeric ids
 * (promos like "TG017", "PR-SW") are left verbatim — zero-padding would corrupt
 * their canonical form. Already-padded numeric ids are a no-op.
 */
export function padLocalId(localId: string, paddingWidth: number): string {
  return /^\d+$/.test(localId) ? localId.padStart(paddingWidth, "0") : localId;
}
