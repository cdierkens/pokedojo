import { afterEach, describe, expect, it, vi } from "vitest";

import { durationBucket, resultCountBucket, trackBuilderCardAdd, trackBuilderSearch } from "./search-analytics";

describe("search analytics helpers", () => {
  afterEach(() => {
    delete window.umami;
  });

  it("maps result count bucket boundaries", () => {
    expect(resultCountBucket(0)).toBe("0");
    expect(resultCountBucket(1)).toBe("1-10");
    expect(resultCountBucket(10)).toBe("1-10");
    expect(resultCountBucket(11)).toBe("11-50");
    expect(resultCountBucket(50)).toBe("11-50");
    expect(resultCountBucket(51)).toBe("51+");
  });

  it("maps duration bucket boundaries", () => {
    expect(durationBucket(0)).toBe("lt100");
    expect(durationBucket(99)).toBe("lt100");
    expect(durationBucket(100)).toBe("100-500");
    expect(durationBucket(499)).toBe("100-500");
    expect(durationBucket(500)).toBe("500-1500");
    expect(durationBucket(1499)).toBe("500-1500");
    expect(durationBucket(1500)).toBe("gt1500");
  });

  it("emits bucketed builder-search payloads", () => {
    const track = vi.fn();
    window.umami = { track };
    trackBuilderSearch({ durationMs: 150, match: "literal", outcome: "success", totalMatching: 10 });
    trackBuilderSearch({ durationMs: 1500, match: "none", outcome: "error" });
    expect(track).toHaveBeenNthCalledWith(1, "builder-search", {
      durationBucket: "100-500",
      match: "literal",
      outcome: "success",
      resultBucket: "1-10",
    });
    expect(track).toHaveBeenNthCalledWith(2, "builder-search", {
      durationBucket: "gt1500",
      match: "none",
      outcome: "error",
      resultBucket: "0",
    });
  });

  it("emits builder-card-add outcomes", () => {
    const track = vi.fn();
    window.umami = { track };
    for (const outcome of ["added", "incremented", "copy-limit", "unaddable"] as const) {
      trackBuilderCardAdd(outcome);
    }
    expect(track.mock.calls).toEqual([
      ["builder-card-add", { outcome: "added" }],
      ["builder-card-add", { outcome: "incremented" }],
      ["builder-card-add", { outcome: "copy-limit" }],
      ["builder-card-add", { outcome: "unaddable" }],
    ]);
  });
});
