import { describe, expect, it } from "vitest";

import { SET_BY_LIVE_CODE, SET_BY_TCGDEX_ID, SET_CATALOG } from "./index.js";

const duplicates = (values: readonly string[]) =>
  [...new Set(values.filter((v, i) => values.indexOf(v) !== i))].sort();

describe("generated SET_CATALOG", () => {
  it("is non-empty", () => {
    expect(SET_CATALOG.length).toBeGreaterThan(0);
  });

  it("has unique liveCodes and tcgdexIds so the lookup maps lose nothing", () => {
    expect(duplicates(SET_CATALOG.map((s) => s.liveCode))).toEqual([]);
    expect(duplicates(SET_CATALOG.map((s) => s.tcgdexId))).toEqual([]);
    expect(SET_BY_LIVE_CODE.size).toBe(SET_CATALOG.length);
    expect(SET_BY_TCGDEX_ID.size).toBe(SET_CATALOG.length);
  });

  it("is sorted by liveCode", () => {
    const codes = SET_CATALOG.map((s) => s.liveCode);
    expect(codes).toEqual([...codes].sort((a, b) => a.localeCompare(b, "en")));
  });
});
