import type { FormatWindowDoc } from "@pokedojo/types";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { CreateDeckMetadataInput } from "./create.js";

import { resolveCreateDeckMetadata } from "./create.js";

const currentWindow = (label: string): FormatWindowDoc => ({
  fetchedAt: "2026-10-22T00:00:00.000Z",
  label,
  ruleset: { id: "standard", label: "Standard" },
  sourceUrl: "https://limitlesstcg.com/decks",
});

const run = (input: CreateDeckMetadataInput) =>
  Effect.runPromise(Effect.either(resolveCreateDeckMetadata(input)));

describe("resolveCreateDeckMetadata", () => {
  it("seeds Standard with the current window when the format field is absent", async () => {
    await expect(
      run({ currentWindow: currentWindow("TEF-30C"), format: undefined, ruleset: { id: "standard" } }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: "TEF-30C", ruleset: { id: "standard", label: "Standard" } },
    });
  });

  it("creates Standard with no window when the current window is missing", async () => {
    await expect(
      run({ currentWindow: null, format: undefined, ruleset: { id: "standard" } }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: null, ruleset: { id: "standard", label: "Standard" } },
    });
  });

  it("keeps an explicit empty format as not set", async () => {
    await expect(
      run({ currentWindow: currentWindow("TEF-30C"), format: "", ruleset: { id: "standard" } }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: null, ruleset: { id: "standard", label: "Standard" } },
    });
  });

  it("keeps an explicit null format as not set", async () => {
    await expect(
      run({ currentWindow: currentWindow("TEF-30C"), format: null, ruleset: { id: "standard" } }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: null, ruleset: { id: "standard", label: "Standard" } },
    });
  });

  it("treats whitespace-only input as not set", async () => {
    await expect(
      run({ currentWindow: currentWindow("TEF-30C"), format: "   ", ruleset: { id: "standard" } }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: null, ruleset: { id: "standard", label: "Standard" } },
    });
  });

  it.each(["expanded", "glc", "unlimited"] as const)(
    "clears the format for known non-Standard ruleset %s",
    async (id) => {
      await expect(
        run({ currentWindow: currentWindow("TEF-30C"), format: undefined, ruleset: { id } }),
      ).resolves.toMatchObject({
        _tag: "Right",
        right: { format: null, ruleset: { id, label: id === "glc" ? "GLC" : id === "expanded" ? "Expanded" : "Unlimited" } },
      });
    },
  );

  it("rejects a supplied window on a known non-Standard ruleset", async () => {
    await expect(
      run({ currentWindow: null, format: "TEF-30C", ruleset: { id: "expanded" } }),
    ).resolves.toMatchObject({
      _tag: "Left",
      left: { _tag: "FormatNotAllowedError", field: "format" },
    });
  });

  it("accepts an open ruleset with a stable id and display name", async () => {
    await expect(
      run({ currentWindow: null, format: null, ruleset: { id: "TRIAL:X", label: " Trial X " } }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: null, ruleset: { id: "trial:x", label: "Trial X" } },
    });
  });

  it("preserves the current window for an open ruleset", async () => {
    await expect(
      run({ currentWindow: currentWindow("TEF-30C"), format: "TEF-30C", ruleset: { id: "trial", label: "Trial" } }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: "TEF-30C", ruleset: { id: "trial", label: "Trial" } },
    });
  });

  it("accepts a valid custom window and stores its canonical label", async () => {
    await expect(
      run({ currentWindow: null, format: " tef-30c ", ruleset: { id: "standard" } }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: "TEF-30C", ruleset: { id: "standard", label: "Standard" } },
    });
  });

  it("rejects an unknown custom window", async () => {
    await expect(
      run({ currentWindow: null, format: "ZZZ-30C", ruleset: { id: "standard" } }),
    ).resolves.toMatchObject({
      _tag: "Left",
      left: { _tag: "InvalidFormatWindowError", field: "format" },
    });
  });

  it("accepts the current window as opaque even when the catalog does not know the set", async () => {
    await expect(
      run({ currentWindow: currentWindow("ZZZ-30C"), format: "ZZZ-30C", ruleset: { id: "standard" } }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: "ZZZ-30C", ruleset: { id: "standard", label: "Standard" } },
    });
  });

  it("accepts an existing stored window as opaque", async () => {
    await expect(
      run({
        currentWindow: null,
        existingFormat: "ZZZ-30C",
        format: "ZZZ-30C",
        ruleset: { id: "standard" },
      }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: "ZZZ-30C", ruleset: { id: "standard", label: "Standard" } },
    });
  });

  it("rejects an invalid open id before resolving the format", async () => {
    await expect(
      run({ currentWindow: null, format: null, ruleset: { id: "my trial", label: "Mine" } }),
    ).resolves.toMatchObject({
      _tag: "Left",
      left: { _tag: "InvalidRulesetError", field: "rulesetId" },
    });
  });

  it("rejects an open id without a display name", async () => {
    await expect(
      run({ currentWindow: null, format: null, ruleset: { id: "trial", label: " " } }),
    ).resolves.toMatchObject({
      _tag: "Left",
      left: { _tag: "InvalidRulesetError", field: "rulesetLabel" },
    });
  });
});
