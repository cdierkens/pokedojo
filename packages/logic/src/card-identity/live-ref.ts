import { SET_BY_LIVE_CODE } from "../set-catalog/lookup.js";
import { cardDocId } from "./doc-id.js";
import { padLocalId } from "./pad.js";

/**
 * Live ref (`SSP 76`) → canonical card doc id (`sv08-076`) via the committed
 * set catalog. Null when the Live code is unknown or ambiguous; callers that
 * need live-Firestore resolution should use CardSearch.getByRef instead.
 */
export function cardDocIdFromLiveRef(setCode: string, collectorNumber: string): null | string {
  const set = SET_BY_LIVE_CODE.get(setCode);
  if (!set) return null;
  return cardDocId(set.tcgdexId, padLocalId(collectorNumber, set.paddingWidth));
}
