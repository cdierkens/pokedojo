import { describe, expect, it } from "vitest";

import { SET_CATALOG } from "../set-catalog/catalog.generated.js";
import { cardImageUrlFromRef } from "./resolve.js";

/**
 * Baseline of the sets whose images are served from our bucket, as of the
 * cutover from hand-maintained maps to the generated catalog. A catalog regen
 * that adds a set extends this list; one that drops or re-ids a set changes
 * live image URLs and must be a deliberate edit here.
 */
const SELF_HOSTED_BASELINE: Readonly<Record<string, string>> = {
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

describe("self-hosted image baseline", () => {
  it("every baseline set is still self-hosted under the same tcgdex id", () => {
    const hosted = new Map(
      SET_CATALOG.filter((set) => set.selfHosted).map((set) => [set.liveCode, set.tcgdexId]),
    );
    for (const [liveCode, tcgdexId] of Object.entries(SELF_HOSTED_BASELINE)) {
      expect(hosted.get(liveCode), liveCode).toBe(tcgdexId);
    }
  });

  it("baseline sets resolve to their pre-cutover bucket URLs", () => {
    for (const [liveCode, tcgdexId] of Object.entries(SELF_HOSTED_BASELINE)) {
      expect(cardImageUrlFromRef({ collectorNumber: "76", setCode: liveCode })).toBe(
        `https://storage.googleapis.com/cdn.pokedojo.pro/${tcgdexId}/076.jpg`,
      );
    }
  });
});
