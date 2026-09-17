import { describe, expect, it } from "vitest";

import { SET_BY_LIVE_CODE, SET_BY_TCGDEX_ID, SET_CATALOG } from "./index.js";
import { liveAddressableSets } from "./live-addressable.js";

const duplicates = (values: readonly string[]) =>
  [...new Set(values.filter((v, i) => values.indexOf(v) !== i))].sort();

describe("generated SET_CATALOG", () => {
  it("is non-empty", () => {
    expect(SET_CATALOG.length).toBeGreaterThan(0);
  });

  it("has one live-addressable set per liveCode and unique tcgdexIds so lookup maps lose nothing", () => {
    const index = liveAddressableSets(SET_CATALOG);
    expect(index._tag).toBe("resolved");
    expect(duplicates(SET_CATALOG.map((s) => s.tcgdexId))).toEqual([]);
    expect(SET_BY_LIVE_CODE.size).toBe(new Set(SET_CATALOG.map((s) => s.liveCode)).size);
    expect(SET_BY_TCGDEX_ID.size).toBe(SET_CATALOG.length);
  });

  it("keeps zero-card promo sets addressable", () => {
    expect(SET_BY_LIVE_CODE.get("MEP")?.tcgdexId).toBe("mep");
  });

  it("is sorted by liveCode", () => {
    const codes = SET_CATALOG.map((s) => s.liveCode);
    expect(codes).toEqual([...codes].sort((a, b) => a.localeCompare(b, "en")));
  });
});
