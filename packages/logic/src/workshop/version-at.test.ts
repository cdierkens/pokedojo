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

  it("breaks a createdAt tie toward the greatest id, whatever the input order", () => {
    const tied = [version("v-a", 100), version("v-c", 100), version("v-b", 100)];
    expect(Option.getOrNull(versionAt(tied, 150))?.id).toBe("v-c");
    expect(Option.getOrNull(versionAt([...tied].reverse(), 150))?.id).toBe("v-c");
    expect(Option.getOrNull(versionAt(tied, 50))?.id).toBe("v-c");
  });

  it("prefers the given id among versions tied on createdAt", () => {
    const tied = [version("v-a", 100), version("v-c", 100), version("v-b", 100), version("v-z", 300)];
    expect(Option.getOrNull(versionAt(tied, 150, "v-a"))?.id).toBe("v-a");
    expect(Option.getOrNull(versionAt([...tied].reverse(), 150, "v-a"))?.id).toBe("v-a");
    expect(Option.getOrNull(versionAt(tied, 50, "v-b"))?.id).toBe("v-b");
    expect(Option.getOrNull(versionAt(tied, 150, "v-z"))?.id).toBe("v-c");
  });
});
