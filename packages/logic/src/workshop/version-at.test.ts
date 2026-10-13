import type { DeckVersion } from "@pokedojo/types";

import { Option } from "effect";
import { describe, expect, it } from "vitest";

import { versionAt } from "./version-at.js";

const version = (id: string, createdAt: number): DeckVersion => ({
  changeNote: null,
  createdAt,
  deckId: "deck-1",
  decklist: { sections: [] },
  id,
});

const versions = [version("v3", 300), version("v1", 100), version("v2", 200)];

describe("versionAt", () => {
  it("returns none when the deck has no versions", () => {
    expect(Option.isNone(versionAt([], 500))).toBe(true);
  });

  it("picks the newest version created at or before savedAt from unsorted input", () => {
    expect(Option.getOrNull(versionAt(versions, 250))?.id).toBe("v2");
    expect(Option.getOrNull(versionAt(versions, 999))?.id).toBe("v3");
  });

  it("counts a version created exactly at savedAt", () => {
    expect(Option.getOrNull(versionAt(versions, 200))?.id).toBe("v2");
  });

  it("falls back to the oldest version when every version is newer", () => {
    expect(Option.getOrNull(versionAt(versions, 50))?.id).toBe("v1");
  });
});
