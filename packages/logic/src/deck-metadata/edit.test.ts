import type { Deck, FormatWindowDoc, RulesetRef } from "@pokedojo/types";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { EditDeckMetadataInput } from "./edit.js";

import { resolveEditDeckMetadata } from "./edit.js";

const deck = (ruleset: RulesetRef, format: null | string): Deck => ({
  archetype: null,
  createdAt: 1,
  currentVersionId: "v1",
  format,
  id: "deck-1",
  name: "Deck",
  notes: "",
  parentDeckId: null,
  ruleset,
  updatedAt: 1,
});

const currentWindow = (label: string): FormatWindowDoc => ({
  fetchedAt: "2026-10-22T00:00:00.000Z",
  label,
  ruleset: { id: "standard", label: "Standard" },
  sourceUrl: "https://limitlesstcg.com/decks",
});

const run = (input: EditDeckMetadataInput) =>
  Effect.runPromise(Effect.either(resolveEditDeckMetadata(input)));

const standard = { id: "standard", label: "Standard" };
const expanded = { id: "expanded", label: "Expanded" };

describe("resolveEditDeckMetadata", () => {
  it("keeps the current window on an unchanged Standard deck", async () => {
    await expect(
      run({
        currentWindow: currentWindow("TEF-30C"),
        deck: deck(standard, null),
        format: "TEF-30C",
        ruleset: { id: "standard" },
      }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: "TEF-30C", ruleset: standard },
    });
  });

  it("keeps an explicit Not set on an unchanged Standard deck", async () => {
    await expect(
      run({
        currentWindow: currentWindow("TEF-30C"),
        deck: deck(standard, "TEF-30C"),
        format: "",
        ruleset: { id: "standard" },
      }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: null, ruleset: standard },
    });
  });

  it("does not auto-fill when a ruleset change to Standard submits Not set", async () => {
    await expect(
      run({
        currentWindow: currentWindow("TEF-30C"),
        deck: deck(expanded, null),
        format: "",
        ruleset: { id: "standard" },
      }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: null, ruleset: standard },
    });
  });

  it("accepts the submitted current window when a ruleset changes to Standard", async () => {
    await expect(
      run({
        currentWindow: currentWindow("TEF-30C"),
        deck: deck(expanded, null),
        format: "TEF-30C",
        ruleset: { id: "standard" },
      }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: "TEF-30C", ruleset: standard },
    });
  });

  it("clears a stale window when a ruleset changes to known non-Standard", async () => {
    await expect(
      run({
        currentWindow: currentWindow("TEF-30C"),
        deck: deck(standard, "TEF-30C"),
        format: "TEF-30C",
        ruleset: { id: "expanded" },
      }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: null, ruleset: expanded },
    });
  });

  it("rejects a supplied window on an unchanged known non-Standard deck", async () => {
    await expect(
      run({
        currentWindow: currentWindow("TEF-30C"),
        deck: deck(expanded, null),
        format: "TEF-30C",
        ruleset: { id: "expanded" },
      }),
    ).resolves.toMatchObject({
      _tag: "Left",
      left: { _tag: "FormatNotAllowedError", field: "format" },
    });
  });

  it("keeps an unchanged known non-Standard deck at Not set", async () => {
    await expect(
      run({
        currentWindow: null,
        deck: deck(expanded, null),
        format: "",
        ruleset: { id: "expanded" },
      }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: null, ruleset: expanded },
    });
  });

  it("preserves the selection when a ruleset changes to open", async () => {
    await expect(
      run({
        currentWindow: currentWindow("TEF-30C"),
        deck: deck(standard, "TEF-30C"),
        format: "TEF-30C",
        ruleset: { id: "TRIAL:X", label: " Trial X " },
      }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: "TEF-30C", ruleset: { id: "trial:x", label: "Trial X" } },
    });
  });

  it("accepts a new catalog-valid window on an unchanged Standard deck", async () => {
    await expect(
      run({
        currentWindow: null,
        deck: deck(standard, null),
        format: "TEF-30C",
        ruleset: { id: "standard" },
      }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: "TEF-30C", ruleset: standard },
    });
  });

  it("heals a known non-Standard deck that carries a stored window", async () => {
    await expect(
      run({
        currentWindow: null,
        deck: deck(expanded, "TEF-30C"),
        format: "",
        ruleset: { id: "expanded" },
      }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: null, ruleset: expanded },
    });
  });

  it("validates a new custom window", async () => {
    await expect(
      run({
        currentWindow: null,
        deck: deck(standard, null),
        format: " tef-30c ",
        ruleset: { id: "standard" },
      }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: "TEF-30C", ruleset: standard },
    });
  });

  it("rejects an unknown new custom window", async () => {
    await expect(
      run({
        currentWindow: null,
        deck: deck(standard, null),
        format: "ZZZ-30C",
        ruleset: { id: "standard" },
      }),
    ).resolves.toMatchObject({
      _tag: "Left",
      left: { _tag: "InvalidFormatWindowError", field: "format" },
    });
  });

  it("accepts an existing stored window the catalog does not know", async () => {
    await expect(
      run({
        currentWindow: null,
        deck: deck(standard, "ZZZ-30C"),
        format: "ZZZ-30C",
        ruleset: { id: "standard" },
      }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: "ZZZ-30C", ruleset: standard },
    });
  });

  it("accepts the current window even when the catalog does not know it", async () => {
    await expect(
      run({
        currentWindow: currentWindow("ZZZ-30C"),
        deck: deck(standard, null),
        format: "ZZZ-30C",
        ruleset: { id: "standard" },
      }),
    ).resolves.toMatchObject({
      _tag: "Right",
      right: { format: "ZZZ-30C", ruleset: standard },
    });
  });

  it("rejects an invalid open ruleset", async () => {
    await expect(
      run({
        currentWindow: null,
        deck: deck(standard, null),
        format: "",
        ruleset: { id: "my trial", label: "Mine" },
      }),
    ).resolves.toMatchObject({
      _tag: "Left",
      left: { _tag: "InvalidRulesetError", field: "rulesetId" },
    });
  });
});
