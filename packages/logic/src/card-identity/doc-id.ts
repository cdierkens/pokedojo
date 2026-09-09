import { padLocalId } from "./pad.js";

/**
 * The canonical Firestore card docId: `{liveCode}-{paddedLocalId}` (e.g.
 * `SSP-076`). `liveCode` is the TCG Live set code; `localId` is the collector
 * number as a string (may be non-numeric for promos).
 */
export function cardDocId(liveCode: string, localId: string, paddingWidth: number): string {
  return `${liveCode}-${padLocalId(localId, paddingWidth)}`;
}

/**
 * The unpadded ref key `{liveCode}-{collectorNumber}` recovered from a canonical
 * card docId. Inverts `cardDocId` without knowing the set's padding width: the
 * numeric component has its leading zeros stripped; non-numeric collector
 * numbers (promos like "TG017", "PR-SW") are left verbatim. The docId's set
 * code is everything before the first `-` (set codes never contain `-`).
 * Returns null when the docId has no separator.
 *
 * This matches the renderer-side key `${ref.setCode}-${ref.collectorNumber}`,
 * so resolved faces can be looked up by a decklist entry's unpadded ref.
 */
export function refKeyFromDocId(docId: string): null | string {
  const idx = docId.indexOf("-");
  if (idx <= 0) return null;
  const setCode = docId.slice(0, idx);
  const padded = docId.slice(idx + 1);
  const collectorNumber = /^\d+$/.test(padded) ? padded.replace(/^0+/, "") || "0" : padded;
  return `${setCode}-${collectorNumber}`;
}
