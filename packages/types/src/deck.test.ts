import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { DeckReadSchema, DeckSchema } from "./deck.js";

const BASE = {
  archetype: null,
  createdAt: 1,
  currentVersionId: "v1",
  id: "deck-1",
  name: "Test deck",
  notes: "",
  parentDeckId: null,
  updatedAt: 1,
};

const CURRENT = {
  ...BASE,
  format: "TEF-30C",
  ruleset: { id: "standard", label: "Standard" },
};

const LEGACY = {
  ...BASE,
  format: "standard",
};

describe("DeckSchema", () => {
  it("decodes the current ruleset and set window", () => {
    expect(S.decodeUnknownSync(DeckSchema)(CURRENT)).toEqual(CURRENT);
  });

  it("accepts a current deck with no set window", () => {
    const deck = { ...CURRENT, format: null };
    expect(S.decodeUnknownSync(DeckSchema)(deck)).toEqual(deck);
  });

  it("rejects the legacy format enum", () => {
    expect(() => S.decodeUnknownSync(DeckSchema)(LEGACY)).toThrow();
  });

  it("rejects a missing ruleset", () => {
    expect(() => S.decodeUnknownSync(DeckSchema)({ ...BASE, format: null })).toThrow();
  });
});

describe("DeckReadSchema", () => {
  it("decodes a current deck unchanged", () => {
    expect(S.decodeUnknownSync(DeckReadSchema)(CURRENT)).toEqual(CURRENT);
  });

  it("accepts a current deck with no set window", () => {
    const deck = { ...CURRENT, format: null };
    expect(S.decodeUnknownSync(DeckReadSchema)(deck)).toEqual(deck);
  });

  it("normalises a legacy format enum to Standard plus no window", () => {
    expect(S.decodeUnknownSync(DeckReadSchema)(LEGACY)).toEqual({
      ...BASE,
      format: null,
      ruleset: { id: "standard", label: "Standard" },
    });
  });

  it("normalises each legacy enum value", () => {
    expect(S.decodeUnknownSync(DeckReadSchema)({ ...BASE, format: "expanded" })).toMatchObject({
      format: null,
      ruleset: { id: "expanded", label: "Expanded" },
    });
    expect(S.decodeUnknownSync(DeckReadSchema)({ ...BASE, format: "unlimited" })).toMatchObject({
      format: null,
      ruleset: { id: "unlimited", label: "Unlimited" },
    });
  });

  it("rejects an ambiguous document with both ruleset and a legacy enum", () => {
    expect(() =>
      S.decodeUnknownSync(DeckReadSchema)({
        ...CURRENT,
        format: "standard",
      }),
    ).toThrow();
  });

  it("rejects a document with neither a ruleset nor a legacy enum", () => {
    expect(() => S.decodeUnknownSync(DeckReadSchema)({ ...BASE, format: null })).toThrow();
    expect(() => S.decodeUnknownSync(DeckReadSchema)(BASE)).toThrow();
  });

  it("rejects a window label without a ruleset", () => {
    expect(() => S.decodeUnknownSync(DeckReadSchema)({ ...BASE, format: "TEF-30C" })).toThrow();
  });

  it("rejects a ruleset without a format field", () => {
    expect(() =>
      S.decodeUnknownSync(DeckReadSchema)({
        ...BASE,
        ruleset: { id: "standard", label: "Standard" },
      }),
    ).toThrow();
  });
});
