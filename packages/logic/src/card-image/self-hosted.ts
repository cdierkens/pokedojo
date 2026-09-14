import { SET_BY_TCGDEX_ID } from "../set-catalog/lookup.js";

/** True when the set's images are self-hosted on our CDN, per the generated set catalog. */
export function isSelfHostedSetId(tcgdexId: string): boolean {
  return SET_BY_TCGDEX_ID.get(tcgdexId)?.selfHosted ?? false;
}
