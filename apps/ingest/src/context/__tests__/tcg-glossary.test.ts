import { describe, expect, it } from "vitest";

import {
  formatGlossaryForContext,
  TCG_GLOSSARY,
} from "../tcg-glossary.js";

describe("TCG_GLOSSARY", () => {
  it("contains entries in all four categories", () => {
    const categories = new Set(TCG_GLOSSARY.map((e) => e.category));
    expect(categories).toContain("mechanic");
    expect(categories).toContain("card-verb");
    expect(categories).toContain("format");
    expect(categories).toContain("slang");
  });

  it("every entry has term, definition, and category", () => {
    for (const entry of TCG_GLOSSARY) {
      expect(entry.term).toBeTruthy();
      expect(entry.definition).toBeTruthy();
      expect(entry.category).toBeTruthy();
    }
  });

  it("has at least 20 entries", () => {
    expect(TCG_GLOSSARY.length).toBeGreaterThanOrEqual(20);
  });
});

describe("formatGlossaryForContext", () => {
  it("returns a non-empty string", () => {
    const result = formatGlossaryForContext(TCG_GLOSSARY);
    expect(result.length).toBeGreaterThan(0);
  });

  it("includes section header", () => {
    const result = formatGlossaryForContext(TCG_GLOSSARY);
    expect(result).toContain("## TCG Glossary");
  });

  it("includes glossary terms with definitions", () => {
    const result = formatGlossaryForContext(TCG_GLOSSARY);
    expect(result).toContain("**Gusting**");
    expect(result).toContain("Forcing an opponent");
  });

  it("groups entries by category", () => {
    const result = formatGlossaryForContext(TCG_GLOSSARY);
    expect(result).toContain("### Game Mechanics");
    expect(result).toContain("### Card-as-Verb");
    expect(result).toContain("### Format Concepts");
    expect(result).toContain("### Community Slang");
  });
});
