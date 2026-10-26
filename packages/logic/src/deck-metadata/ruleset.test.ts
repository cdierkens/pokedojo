import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { normalizeRulesetForWrite } from "./ruleset.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(Effect.either(effect));

describe("normalizeRulesetForWrite", () => {
  it("canonicalizes a known id and ignores a supplied label", () => {
    expect(Effect.runSync(normalizeRulesetForWrite({ id: "Standard", label: "House rules" }))).toEqual({
      id: "standard",
      label: "Standard",
    });
  });

  it("trims and lowercases an open id and trims its label", () => {
    expect(
      Effect.runSync(normalizeRulesetForWrite({ id: " TRIAL:X ", label: "  Trial X  " })),
    ).toEqual({ id: "trial:x", label: "Trial X" });
  });

  it("rejects an empty id", async () => {
    const result = await run(normalizeRulesetForWrite({ id: "   ", label: "x" }));
    expect(result).toMatchObject({
      _tag: "Left",
      left: { _tag: "InvalidRulesetError", field: "rulesetId", reason: "id" },
    });
  });

  it("rejects an open id with invalid characters", async () => {
    const result = await run(normalizeRulesetForWrite({ id: "my trial", label: "Mine" }));
    expect(result).toMatchObject({
      _tag: "Left",
      left: { _tag: "InvalidRulesetError", field: "rulesetId", reason: "id" },
    });
  });

  it("rejects an open id without a display label", async () => {
    const result = await run(normalizeRulesetForWrite({ id: "trial", label: "   " }));
    expect(result).toMatchObject({
      _tag: "Left",
      left: { _tag: "InvalidRulesetError", field: "rulesetLabel", reason: "label" },
    });
  });
});
