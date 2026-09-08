import { padLocalId } from "./pad.js";

/**
 * The canonical Firestore card docId: `{liveCode}-{paddedLocalId}` (e.g.
 * `SSP-076`). `liveCode` is the TCG Live set code; `localId` is the collector
 * number as a string (may be non-numeric for promos).
 */
export function cardDocId(liveCode: string, localId: string, paddingWidth: number): string {
  return `${liveCode}-${padLocalId(localId, paddingWidth)}`;
}
