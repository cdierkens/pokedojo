import { describe, expect, it } from "vitest";

import {
  formatGlossaryForContext,
  TCG_GLOSSARY,
} from "../tcg-glossary.js";

describe("TCG_GLOSSARY", () => {
  it("contains entries in the supported categories", () => {
    const categories = new Set(TCG_GLOSSARY.map((e) => e.category));
    expect(categories).toContain("mechanic");
    expect(categories).toContain("format");
    expect(categories).toContain("slang");
  });

  it("does not include single-card verb entries", () => {
    expect(TCG_GLOSSARY.some((e) => String(e.category) === "card-verb")).toBe(false);
    const ids = TCG_GLOSSARY.map((e) => e.id);
    for (const id of ["bossd", "ionod", "judged", "nd", "roxanned", "research"]) {
      expect(ids).not.toContain(id);
    }
  });

  it("includes the curated competitive terms", () => {
    const names = TCG_GLOSSARY.map((e) => e.term);
    for (const name of [
      "Archetype",
      "Day 2",
      "Ladder",
      "League Cup",
      "Matchup",
      "Meta",
      "Mirror Match",
      "PTCGL",
      "Regional Championship",
      "Regulation Mark",
      "Rotation",
      "Swiss",
      "Top Cut",
      "Win Condition",
      "Win-and-In",
    ]) {
      expect(names).toContain(name);
    }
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

  it("uses grounded Check-Step KO and Regional Championship definitions", () => {
    const checkStep = TCG_GLOSSARY.find((entry) => entry.id === "check-step-ko");
    const regional = TCG_GLOSSARY.find((entry) => entry.id === "regional");
    expect(checkStep?.definition).toContain("Pokémon Checkup");
    expect(checkStep?.definition).not.toContain("Adrenabrain");
    expect(regional?.definition).toContain("draws players");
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
    expect(result).toContain("### Format Concepts");
    expect(result).toContain("### Community Slang");
    expect(result).not.toContain("### Card-as-Verb");
  });
});
