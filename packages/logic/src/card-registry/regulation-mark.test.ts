import { describe, expect, it } from "vitest";

import { normalizeRegMark, regMarkFloor, STANDARD_REG_MARK } from "./regulation-mark.js";

describe("normalizeRegMark", () => {
  it("uppercases and trims a regulation mark", () => {
    expect(normalizeRegMark("i")).toBe("I");
    expect(normalizeRegMark(" J ")).toBe("J");
    expect(normalizeRegMark("H")).toBe("H");
  });

  it("returns undefined for non-letter or multi-char input", () => {
    expect(normalizeRegMark("foo")).toBeUndefined();
    expect(normalizeRegMark("")).toBeUndefined();
    expect(normalizeRegMark("HI")).toBeUndefined();
    expect(normalizeRegMark(undefined)).toBeUndefined();
  });
});

describe("regMarkFloor", () => {
  it("defaults to the Standard floor", () => {
    expect(regMarkFloor(undefined)).toBe("H");
    expect(STANDARD_REG_MARK).toBe("H");
  });

  it("clamps marks below Standard up to H", () => {
    expect(regMarkFloor("G")).toBe("H");
    expect(regMarkFloor("g")).toBe("H");
  });

  it("keeps marks at or above Standard", () => {
    expect(regMarkFloor("H")).toBe("H");
    expect(regMarkFloor("I")).toBe("I");
    expect(regMarkFloor("i")).toBe("I");
  });
});
