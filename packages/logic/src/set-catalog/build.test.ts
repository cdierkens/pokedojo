import { describe, expect, it } from "vitest";

import type { SetCatalogEntry } from "./types.js";

import { buildSetCatalog, diffSetCatalog } from "./build.js";

const SSP_DOC = {
  cardCount: 252,
  era: "sv",
  liveCode: "SSP",
  name: "Surging Sparks",
  paddingWidth: 3,
  releaseDate: "2024-11-08",
  tcgdexId: "sv08",
};
const BS_DOC = { ...SSP_DOC, era: "base", liveCode: "BS", name: "Base Set", releaseDate: null, tcgdexId: "base1" };

describe("buildSetCatalog", () => {
  it("marks a set self-hosted iff its tcgdexId has images in the coverage report", () => {
    const catalog = buildSetCatalog([SSP_DOC, BS_DOC], new Set(["sv08"]));
    expect(catalog.map((e) => [e.liveCode, e.selfHosted])).toEqual([
      ["BS", false],
      ["SSP", true],
    ]);
  });

  it("carries every Firestore field through unchanged", () => {
    const [entry] = buildSetCatalog([SSP_DOC], new Set());
    expect(entry).toEqual({ ...SSP_DOC, selfHosted: false });
  });
});

describe("diffSetCatalog", () => {
  const ssp: SetCatalogEntry = { ...SSP_DOC, selfHosted: true };
  const bs: SetCatalogEntry = { ...BS_DOC, selfHosted: false };

  it("reports no drift for identical catalogs", () => {
    expect(diffSetCatalog([ssp, bs], [bs, ssp])).toEqual({ added: [], changed: [], removed: [] });
  });

  it("reports added, removed and changed liveCodes", () => {
    const diff = diffSetCatalog([ssp, bs], [{ ...ssp, cardCount: 253 }, { ...bs, liveCode: "TEF", tcgdexId: "sv05" }]);
    expect(diff).toEqual({ added: ["TEF"], changed: ["SSP"], removed: ["BS"] });
  });
});
