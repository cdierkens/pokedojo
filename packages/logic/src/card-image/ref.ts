import type { CardReference } from "../card-registry/types.js";

import { isSelfHostedSetId } from "./on-disk.js";
import { cardImageUrl } from "./url.js";

/**
 * TCG Live set code → TCGdex id for self-hosted (sv/me era) sets. One entry per
 * set, hand-maintained alongside FOLDER_TO_TCGDEX_ID/SET_CODE_OVERRIDES. New
 * self-hosted sets add a row; can later be code-generated from the `sets`
 * collection. Values must all be members of SELF_HOSTED_SET_IDS (enforced by
 * test).
 */
export const LIVE_CODE_TO_TCGDEX_ID: Readonly<Record<string, string>> = {
  ASC: "me02.5",
  BLK: "sv10.5b",
  CRI: "me04",
  DRI: "sv10",
  JTG: "sv09",
  MEE: "mee",
  MEG: "me01",
  MEP: "mep",
  MEW: "sv03.5",
  OBF: "sv03",
  PAF: "sv04.5",
  PAL: "sv02",
  PAR: "sv04",
  PBL: "me05",
  PFL: "me02",
  POR: "me03",
  PRE: "sv08.5",
  SCR: "sv07",
  SFA: "sv06.5",
  SSP: "sv08",
  SVE: "sve",
  SVI: "sv01",
  SVP: "svp",
  TEF: "sv05",
  TWM: "sv06",
  WHT: "sv10.5w",
};

/**
 * Canonical thumbnail URL for a card ref, or null when the set is not self-hosted
 * (legacy) or unknown. Pure — no side effects, no fetch.
 */
export function cardImageUrlFromRef(ref: CardReference): null | string {
  const tcgdexId = LIVE_CODE_TO_TCGDEX_ID[ref.setCode];
  if (tcgdexId === undefined || !isSelfHostedSetId(tcgdexId)) return null;
  return cardImageUrl(tcgdexId, ref.collectorNumber);
}
