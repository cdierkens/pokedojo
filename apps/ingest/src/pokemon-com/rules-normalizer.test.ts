import { Effect } from "effect";
import { readFile, rm } from "node:fs/promises";
import * as path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { normalizeRulesDocument } from "./rules-normalizer.js";

const TEST_OUTPUT_DIR = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "docs",
  "knowledge",
);

describe("rules-normalizer", () => {
  afterAll(async () => {
    // Clean up test output
    await rm(TEST_OUTPUT_DIR, { force: true, recursive: true });
  });

  it("converts PDF text to markdown with section headings", async () => {
    const input = {
      category: "rulebook" as const,
      content: `
--- Page 1 ---
POKÉMON TRADING CARD GAME RULES   1 Becoming a Pokémon Trainer   This section explains...
--- Page 2 ---
1.1 The Basics   Each player starts with a deck of exactly 60 cards.   1.2 Card Types   There are three main card types: Pokémon, Trainer, and Energy.
`,
      contentHash: "sha256:abc123",
      isPdf: true,
      slug: "tcg-rulebook",
      sourceUrl: "https://pokemon.com/rules/rulebook.pdf",
      title: "Pokémon TCG Rulebook",
    };

    const result = await Effect.runPromise(normalizeRulesDocument(input));

    expect(result.slug).toBe("tcg-rulebook");
    expect(result.filesWritten).toHaveLength(1);
    expect(result.filesWritten[0]).toContain("tcg-rulebook.md");

    const content = await readFile(result.filesWritten[0], "utf-8");
    expect(content).toContain("---");
    expect(content).toContain('title: "Pokémon TCG Rulebook"');
    expect(content).toContain("contentHash: \"sha256:abc123\"");
    // Section headings detected
    expect(content).toContain("## 1.1 The Basics");
    expect(content).toContain("## 1.2 Card Types");
  });

  it("converts HTML content to markdown for banned list", async () => {
    const input = {
      category: "banned-list" as const,
      content: `<html><body>
<h2>Standard Format</h2>
<p>Lysandre's Trump Card (PHF 99)</p>
<h2>Expanded Format</h2>
<p>Forest of Giant Plants (AOR 74)</p>
</body></html>`,
      contentHash: "sha256:def456",
      isPdf: false,
      slug: "banned-card-list",
      sourceUrl: "https://pokemon.com/rules/banned",
      title: "Pokémon TCG Banned Card List",
    };

    const result = await Effect.runPromise(normalizeRulesDocument(input));

    expect(result.slug).toBe("banned-card-list");
    expect(result.filesWritten.length).toBeGreaterThanOrEqual(1);

    const mdContent = await readFile(result.filesWritten[0], "utf-8");
    expect(mdContent).toContain('title: "Pokémon TCG Banned Card List"');
    expect(mdContent).toContain("Standard Format");
  });

  it("produces JSON output for banned-list category", async () => {
    const input = {
      category: "banned-list" as const,
      content: `<html><body>
<h2>Standard Format</h2>
<p>Lysandre's Trump Card (PHF 99) - Banned for disrupting game flow</p>
</body></html>`,
      contentHash: "sha256:ghi789",
      isPdf: false,
      slug: "banned-list-json-test",
      sourceUrl: "https://pokemon.com/rules/banned",
      title: "Banned List",
    };

    const result = await Effect.runPromise(normalizeRulesDocument(input));

    const jsonFile = result.filesWritten.find((f) => f.endsWith(".json"));
    expect(jsonFile).toBeDefined();

    if (jsonFile) {
      const json = JSON.parse(await readFile(jsonFile, "utf-8"));
      expect(json.cards).toBeInstanceOf(Array);
      expect(json.lastUpdated).toBeDefined();
    }
  });

  it("handles empty content gracefully", async () => {
    const input = {
      category: "errata" as const,
      content: "",
      contentHash: "sha256:empty",
      isPdf: true,
      slug: "empty-test",
      sourceUrl: "https://pokemon.com/rules/empty",
      title: "Empty Document",
    };

    const result = await Effect.runPromise(normalizeRulesDocument(input));
    expect(result.filesWritten).toHaveLength(2); // .md + .json for errata
  });
});
