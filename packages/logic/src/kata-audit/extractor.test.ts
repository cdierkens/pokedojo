import { describe, expect, it } from "vitest";

import { extractCardMentions } from "./extractor.js";

const CORPUS = [
  "Munkidori",
  "Fezandipiti ex",
  "Boss's Orders",
  "Dragapult ex",
  "Radiant Alakazam",
  "Manaphy",
  "Rare Candy",
  "Mew ex",
  "Ultra Ball",
];

describe("extractCardMentions", () => {
  it("finds a single card name inside a sentence", () => {
    const text = "Munkidori's Adrena-Brain moves damage counters.";
    expect(extractCardMentions(text, CORPUS)).toEqual(["Munkidori"]);
  });

  it("finds multi-word card names", () => {
    const text = "Boss's Orders lets you pull up a benched target.";
    expect(extractCardMentions(text, CORPUS)).toEqual(["Boss's Orders"]);
  });

  it("finds ex suffix cards", () => {
    const text = "Mew ex uses Restart, and Dragapult ex spreads damage.";
    const result = extractCardMentions(text, CORPUS);
    expect(result).toContain("Mew ex");
    expect(result).toContain("Dragapult ex");
  });

  it("is case-insensitive on the haystack but preserves canonical casing", () => {
    const text = "munkidori is very good.";
    expect(extractCardMentions(text, CORPUS)).toEqual(["Munkidori"]);
  });

  it("dedupes repeated mentions", () => {
    const text = "Munkidori Munkidori Munkidori.";
    expect(extractCardMentions(text, CORPUS)).toEqual(["Munkidori"]);
  });

  it("only matches on word boundaries — does not match inside another word", () => {
    const text = "The Manaphysical harmony is unrelated.";
    expect(extractCardMentions(text, CORPUS)).toEqual([]);
  });

  it("prefers the longer match when one card name is a prefix of another", () => {
    const corpus = ["Dragapult", "Dragapult ex"];
    const text = "Dragapult ex hits the bench.";
    expect(extractCardMentions(text, corpus)).toEqual(["Dragapult ex"]);
  });

  it("returns an empty array when nothing matches", () => {
    expect(extractCardMentions("Some unrelated prose about coffee.", CORPUS)).toEqual([]);
  });

  it("handles apostrophes and other punctuation adjacent to names", () => {
    const text = "You play Boss's Orders, then Rare Candy.";
    const result = extractCardMentions(text, CORPUS);
    expect(result).toContain("Boss's Orders");
    expect(result).toContain("Rare Candy");
  });

  it("returns matches sorted alphabetically for stable output", () => {
    const text = "Ultra Ball, Munkidori, Rare Candy.";
    expect(extractCardMentions(text, CORPUS)).toEqual([
      "Munkidori",
      "Rare Candy",
      "Ultra Ball",
    ]);
  });
});
