import { describe, expect, it } from "vitest";

import { extractTerms, termsToGlossaryEntries } from "./extractor";

describe("extractTerms", () => {
  it("should count occurrences of known terms in text", () => {
    const text = "Sequencing is important. Good sequencing wins games. Prize mapping helps too.";
    const result = extractTerms(text);
    expect(result.get("Sequencing")).toBe(2);
    expect(result.get("Prize Mapping")).toBe(1);
  });

  it("should match term aliases", () => {
    const text = "Uptrading is great. Uptrade more often. The prize map shows the way.";
    const result = extractTerms(text);
    expect(result.get("Uptrading")).toBe(2);
    expect(result.get("Prize Mapping")).toBe(1);
  });

  it("should return empty map for input with no known terms", () => {
    const text = "This text has no TCG terms at all.";
    const result = extractTerms(text);
    expect(result.size).toBe(0);
  });

  it("should be case insensitive", () => {
    const text = "SEQUENCING is great. Sequencing wins. sequencing is key.";
    const result = extractTerms(text);
    expect(result.get("Sequencing")).toBe(3);
  });

  it("should not double-count shorter patterns inside longer ones", () => {
    const text = "The board state is strong. Check-step ko was crucial.";
    const result = extractTerms(text);
    expect(result.get("Board State")).toBe(1);
    expect(result.get("Check-Step KO")).toBe(1);
  });

  it("should handle empty string input", () => {
    const result = extractTerms("");
    expect(result.size).toBe(0);
  });
});

describe("termsToGlossaryEntries", () => {
  it("should convert term counts to glossary entries with sourceRef", () => {
    const counts = new Map<string, number>([
      ["Prize Mapping", 1],
      ["Sequencing", 3],
    ]);
    const sourceRef = { retrievedAt: "2026-01-01", source: "test", url: "https://test.com" };
    const result = termsToGlossaryEntries(counts, sourceRef);
    expect(result).toHaveLength(2);
    const sequencing = result.find((t) => t.name === "Sequencing");
    const prizeMapping = result.find((t) => t.name === "Prize Mapping");
    expect(sequencing?.frequency).toBe(3);
    expect(sequencing?.sourceRefs).toContainEqual(sourceRef);
    expect(prizeMapping?.frequency).toBe(1);
  });

  it("maps known terms and fallback terms to valid glossary display categories", () => {
    const counts = new Map<string, number>([
      ["Unknown Term", 2],
      ["Uptrading", 1],
    ]);
    const sourceRef = { retrievedAt: "2026-01-01", source: "test", url: "https://test.com" };
    const result = termsToGlossaryEntries(counts, sourceRef);
    expect(result.find((t) => t.name === "Uptrading")?.category).toBe("Strategy");
    expect(result.find((t) => t.name === "Unknown Term")?.category).toBe("Game State");
  });
});
