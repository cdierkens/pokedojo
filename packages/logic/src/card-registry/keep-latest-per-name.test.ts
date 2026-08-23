import { describe, expect, it } from "vitest";

import { keepLatestPerName } from "./keep-latest-per-name.js";

interface Printing {
  readonly name: string;
  readonly regulationMark: null | string;
  readonly setName: string;
}

describe("keepLatestPerName", () => {
  it("keeps the highest regulation mark per name", () => {
    const items: Printing[] = [
      { name: "Switch", regulationMark: "E", setName: "Battle Styles" },
      { name: "Switch", regulationMark: "H", setName: "Surging Sparks" },
      { name: "Gust of Wind", regulationMark: null, setName: "Base Set" },
    ];
    const result = keepLatestPerName(items);
    expect(result.map((i) => i.name)).toEqual(["Switch", "Gust of Wind"]);
    expect(result[0]?.regulationMark).toBe("H");
  });

  it("preserves first-seen order", () => {
    const items: Printing[] = [
      { name: "B", regulationMark: "H", setName: "S" },
      { name: "A", regulationMark: "H", setName: "S" },
      { name: "B", regulationMark: "I", setName: "S" },
    ];
    expect(keepLatestPerName(items).map((i) => i.name)).toEqual(["B", "A"]);
  });

  it("breaks regulation-mark ties by set name", () => {
    const items: Printing[] = [
      { name: "X", regulationMark: "H", setName: "Zeta" },
      { name: "X", regulationMark: "H", setName: "Alpha" },
    ];
    expect(keepLatestPerName(items)[0]?.setName).toBe("Zeta");
  });

  it("returns an empty array for empty input", () => {
    expect(keepLatestPerName([])).toEqual([]);
  });
});
