import { describe, expect, it } from "vitest";

import { liveAddressableSets, resolveLiveAddressableSet } from "./live-addressable.js";

const set = (tcgdexId: string, liveCode: string) => ({ liveCode, tcgdexId });

describe("resolveLiveAddressableSet", () => {
  it("returns none for no candidates", () => {
    expect(resolveLiveAddressableSet([])).toEqual({ _tag: "none" });
  });

  it("returns the only candidate", () => {
    const ssp = set("sv08", "SSP");
    expect(resolveLiveAddressableSet([ssp])).toEqual({ _tag: "resolved", set: ssp });
  });

  it("picks the parent whose tcgdexId prefixes every companion", () => {
    const main = set("30th", "30C");
    const classic = set("30th-c", "30C");
    expect(resolveLiveAddressableSet([classic, main])).toEqual({ _tag: "resolved", set: main });
  });

  it("is ambiguous when no candidate is a prefix parent of all others", () => {
    expect(resolveLiveAddressableSet([set("sv08", "SSP"), set("sv09", "SSP")])).toEqual({
      _tag: "ambiguous",
      tcgdexIds: ["sv08", "sv09"],
    });
  });

  it("is ambiguous when two candidates share the same tcgdexId", () => {
    expect(resolveLiveAddressableSet([set("sv08", "SSP"), set("sv08", "SSP")])).toEqual({
      _tag: "ambiguous",
      tcgdexIds: ["sv08", "sv08"],
    });
  });
});

describe("resolveLiveAddressableSet edge cases", () => {
  it("never lets a blank tcgdexId act as the universal parent", () => {
    expect(resolveLiveAddressableSet([set("", "SSP"), set("sv08", "SSP")])).toEqual({
      _tag: "ambiguous",
      tcgdexIds: ["", "sv08"],
    });
  });

  it("resolves prefix chains to the shortest id", () => {
    expect(resolveLiveAddressableSet([set("abc", "X"), set("a", "X"), set("ab", "X")])).toEqual({
      _tag: "resolved",
      set: set("a", "X"),
    });
  });

  it("treats a dotted sibling as a companion of its prefix (upstream must give siblings distinct codes)", () => {
    expect(resolveLiveAddressableSet([set("sv08", "SSP"), set("sv08.5", "SSP")])).toEqual({
      _tag: "resolved",
      set: set("sv08", "SSP"),
    });
  });
});

describe("liveAddressableSets", () => {
  it("keeps zero-card promo sets and drops prefix companions", () => {
    const mep = { ...set("mep", "MEP"), cardCount: 0 };
    const main = { ...set("30th", "30C"), cardCount: 128 };
    const classic = { ...set("30th-c", "30C"), cardCount: 0 };
    const result = liveAddressableSets([mep, classic, main]);
    expect(result._tag).toBe("resolved");
    if (result._tag === "resolved") {
      expect([...result.byLiveCode.keys()].sort()).toEqual(["30C", "MEP"]);
      expect(result.byLiveCode.get("30C")).toBe(main);
    }
  });

  it("reports the first ambiguous live code", () => {
    const result = liveAddressableSets([set("sv08", "SSP"), set("sv09", "SSP")]);
    expect(result).toEqual({ _tag: "ambiguous", liveCode: "SSP", tcgdexIds: ["sv08", "sv09"] });
  });
});
