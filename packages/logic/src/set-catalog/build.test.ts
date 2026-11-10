import { Effect, Either } from "effect";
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
  it("marks a set self-hosted iff its tcgdexId has images in the coverage report", async () => {
    const catalog = await Effect.runPromise(buildSetCatalog([SSP_DOC, BS_DOC], new Set(["sv08"])));
    expect(catalog.map((e) => [e.liveCode, e.selfHosted])).toEqual([
      ["BS", false],
      ["SSP", true],
    ]);
  });

  it("carries every Firestore field through unchanged", async () => {
    const [entry] = await Effect.runPromise(buildSetCatalog([SSP_DOC], new Set()));
    expect(entry).toEqual({ ...SSP_DOC, selfHosted: false });
  });

  it("fails when unrelated sets share one live code", async () => {
    const result = await Effect.runPromise(Effect.either(buildSetCatalog([
      { ...SSP_DOC, tcgdexId: "sv08" },
      { ...SSP_DOC, name: "Other", tcgdexId: "sv09" },
    ], new Set())));
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) {
      expect(result.left).toMatchObject({
        _tag: "DuplicateLiveCodeError",
        liveCode: "SSP",
        tcgdexIds: ["sv08", "sv09"],
      });
    }
  });

  it("collapses a set present under both its live-code and tcgdexId key mid-migration", async () => {
    const catalog = await Effect.runPromise(buildSetCatalog([SSP_DOC, { ...SSP_DOC }], new Set()));
    expect(catalog.map((s) => s.tcgdexId)).toEqual(["sv08"]);
  });

  it("allows a companion set named under its parent to share a live code", async () => {
    const catalog = await Effect.runPromise(buildSetCatalog([
      { ...SSP_DOC, tcgdexId: "30th" },
      { ...SSP_DOC, cardCount: 0, name: "Classic Collection", tcgdexId: "30th-c" },
    ], new Set()));
    expect(catalog.map((s) => s.tcgdexId)).toEqual(["30th", "30th-c"]);
  });

  it("drops a retired set id before indexing live codes", async () => {
    const catalog = await Effect.runPromise(buildSetCatalog(
      [
        { ...SSP_DOC, liveCode: "SIT:TG", name: "Silver Tempest Trainer Gallery", tcgdexId: "swsh12.5tg" },
        { ...SSP_DOC, liveCode: "SIT:TG", name: "Silver Tempest Trainer Gallery", tcgdexId: "swsh12tg" },
      ],
      new Set(),
    ));
    expect(catalog.map((s) => s.tcgdexId)).toEqual(["swsh12tg"]);
  });

  it("still fails when two sets that are both current share a live code", async () => {
    const result = await Effect.runPromise(Effect.either(buildSetCatalog(
      [
        { ...SSP_DOC, liveCode: "SIT:TG", name: "Silver Tempest", tcgdexId: "swsh12" },
        { ...SSP_DOC, liveCode: "SIT:TG", name: "Other Set", tcgdexId: "swsh13" },
      ],
      new Set(),
    )));
    expect(Either.isLeft(result)).toBe(true);
  });
});

describe("diffSetCatalog", () => {
  const ssp: SetCatalogEntry = { ...SSP_DOC, selfHosted: true };
  const bs: SetCatalogEntry = { ...BS_DOC, selfHosted: false };

  it("reports no drift for identical catalogs", () => {
    expect(diffSetCatalog([ssp, bs], [bs, ssp])).toEqual({ added: [], changed: [], removed: [] });
  });

  it("reports added, removed and changed tcgdexIds", () => {
    const diff = diffSetCatalog([ssp, bs], [{ ...ssp, cardCount: 253 }, { ...bs, liveCode: "TEF", tcgdexId: "sv05" }]);
    expect(diff).toEqual({ added: ["sv05"], changed: ["sv08"], removed: ["base1"] });
  });
});
