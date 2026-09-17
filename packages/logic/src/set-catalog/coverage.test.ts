import { Effect, Either } from "effect";
import { describe, expect, it } from "vitest";

import { selfHostedSetIdsFromCoverage } from "./coverage.js";

describe("selfHostedSetIdsFromCoverage", () => {
  it("collects the tcgdexId prefix of every image key", async () => {
    const ids = await Effect.runPromise(
      selfHostedSetIdsFromCoverage({
        imageKeys: {
          "30th-c-001": "30th-c/001.jpg",
          "me02.5-001": "me02.5/001.jpg",
          "sv08-076": "sv08/076.jpg",
          "sv08-077": "sv08/077.jpg",
          "sv10.5b-001": "sv10.5b/001.jpg",
          "svp-TG01": "svp/TG01.jpg",
        },
      }),
    );
    expect([...ids].sort()).toEqual(["30th-c", "me02.5", "sv08", "sv10.5b", "svp"]);
  });

  it("fails with a typed error on a malformed report", async () => {
    const result = await Effect.runPromise(Effect.either(selfHostedSetIdsFromCoverage({ nope: 1 })));
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) expect(result.left._tag).toBe("CoverageReportError");
  });
});
