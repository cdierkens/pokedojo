import { describe, expect, it } from "vitest";

import { buildGlossaryDefinitionPrompt, GLOSSARY_DEFINITION_SYSTEM_PROMPT } from "../prompts/definition.js";

describe("GLOSSARY_DEFINITION_SYSTEM_PROMPT", () => {
  it("instructs Gemini to produce JSON with definition and relatedTerms", () => {
    expect(GLOSSARY_DEFINITION_SYSTEM_PROMPT).toContain("definition");
    expect(GLOSSARY_DEFINITION_SYSTEM_PROMPT).toContain("relatedTerms");
    expect(GLOSSARY_DEFINITION_SYSTEM_PROMPT).toContain("JSON");
  });

  it("focuses on Pokémon TCG context", () => {
    expect(GLOSSARY_DEFINITION_SYSTEM_PROMPT).toContain("Pokémon TCG");
  });
});

describe("buildGlossaryDefinitionPrompt", () => {
  it("includes the term name", () => {
    const prompt = buildGlossaryDefinitionPrompt({
      aliases: [],
      definition: "A gusting effect",
      name: "gusting",
      usageContexts: ["He gusted the Pidgeot"],
    });
    expect(prompt).toContain("gusting");
  });

  it("includes existing definition", () => {
    const prompt = buildGlossaryDefinitionPrompt({
      aliases: [],
      definition: "Forcing opponent's Pokémon active",
      name: "gusting",
      usageContexts: ["Boss for game"],
    });
    expect(prompt).toContain("Forcing opponent's Pokémon active");
  });

  it("includes usage contexts", () => {
    const contexts = ["He gusted up Pidgeot", "Need a gust effect"];
    const prompt = buildGlossaryDefinitionPrompt({
      aliases: [],
      definition: "A gusting effect",
      name: "gusting",
      usageContexts: contexts,
    });
    expect(prompt).toContain("He gusted up Pidgeot");
    expect(prompt).toContain("Need a gust effect");
  });

  it("includes aliases when present", () => {
    const prompt = buildGlossaryDefinitionPrompt({
      aliases: ["gust", "gusted"],
      definition: "A gusting effect",
      name: "gusting",
      usageContexts: ["Boss for game"],
    });
    expect(prompt).toContain("gust, gusted");
  });

  it("omits alias line when no aliases", () => {
    const prompt = buildGlossaryDefinitionPrompt({
      aliases: [],
      definition: "def",
      name: "term",
      usageContexts: ["example"],
    });
    expect(prompt).not.toContain("Also known as");
  });

  it("limits usage contexts to 10", () => {
    const contexts = Array.from({ length: 15 }, (_, i) => `Context ${i}`);
    const prompt = buildGlossaryDefinitionPrompt({
      aliases: [],
      definition: "def",
      name: "term",
      usageContexts: contexts,
    });
    expect(prompt).toContain("Context 9");
    expect(prompt).not.toContain("Context 10");
  });
});
