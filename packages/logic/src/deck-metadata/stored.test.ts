import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { validateStoredDeckMetadata } from "./stored.js";

const run = (deck: Parameters<typeof validateStoredDeckMetadata>[0]) =>
  Effect.runPromise(Effect.either(validateStoredDeckMetadata(deck)));

describe("validateStoredDeckMetadata", () => {
  it("leaves a valid Standard deck unchanged", async () => {
    await expect(
      run({ format: "TEF-30C", ruleset: { id: "standard", label: "Standard" } }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: "TEF-30C", ruleset: { id: "standard", label: "Standard" } },
    });
  });

  it("normalizes an open ruleset id on write", async () => {
    await expect(
      run({ format: null, ruleset: { id: "TRIAL:X", label: " Trial X " } }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: null, ruleset: { id: "trial:x", label: "Trial X" } },
    });
  });

  it("rejects a window on a known non-Standard ruleset", async () => {
    await expect(
      run({ format: "TEF-30C", ruleset: { id: "expanded", label: "Expanded" } }),
    ).resolves.toMatchObject({
      _tag: "Left",
      left: { _tag: "FormatNotAllowedError", field: "format" },
    });
  });

  it("rejects an open ruleset without a display name", async () => {
    await expect(
      run({ format: null, ruleset: { id: "trial", label: null } }),
    ).resolves.toMatchObject({
      _tag: "Left",
      left: { _tag: "InvalidRulesetError", field: "rulesetLabel" },
    });
  });
});
