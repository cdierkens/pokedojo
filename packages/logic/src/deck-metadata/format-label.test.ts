import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { parseCustomFormatLabel } from "./format-label.js";

const run = (input: string) => Effect.runPromise(Effect.either(parseCustomFormatLabel(input)));

describe("parseCustomFormatLabel", () => {
  it("accepts a canonical window", async () => {
    await expect(run("TEF-30C")).resolves.toMatchObject({ _tag: "Right", right: "TEF-30C" });
  });

  it("canonicalizes a lowercase, padded window", async () => {
    await expect(run(" tef-30c ")).resolves.toMatchObject({ _tag: "Right", right: "TEF-30C" });
  });

  it("rejects an unknown set", async () => {
    await expect(run("ZZZ-30C")).resolves.toMatchObject({
      _tag: "Left",
      left: { _tag: "InvalidFormatWindowError", field: "format", reason: "unknown-set" },
    });
  });

  it("rejects a catalog-valid label the deck schema cannot store", async () => {
    await expect(run("MCD21-30C")).resolves.toMatchObject({
      _tag: "Left",
      left: { _tag: "InvalidFormatWindowError", field: "format", reason: "invalid-label" },
    });
  });

  it("rejects a malformed label", async () => {
    await expect(run("TEF")).resolves.toMatchObject({
      _tag: "Left",
      left: { _tag: "InvalidFormatWindowError", field: "format", reason: "invalid-label" },
    });
  });
});
