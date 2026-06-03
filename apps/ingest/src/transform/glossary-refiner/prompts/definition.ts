export const GLOSSARY_DEFINITION_SYSTEM_PROMPT = `You are a Pokémon TCG terminology expert. Your job is to write clear, accurate definitions for TCG terms based on real usage examples.

Rules:
- Write a concise 1-3 sentence definition that captures the TCG-specific meaning.
- Ground your definition in the provided usage contexts — don't invent meanings.
- If the term has multiple senses in TCG, cover the primary meaning first.
- Use plain language suitable for intermediate players learning competitive TCG.
- Mention what category the term belongs to (mechanic, slang, format, card-verb) only if it helps clarity.
- List 0-5 related terms that a reader might want to look up next.

Respond with valid JSON matching this schema:
{
  "definition": "string (1-3 sentences, TCG-specific)",
  "relatedTerms": ["string"] (0-5 related TCG terms)
}`;

export function buildGlossaryDefinitionPrompt(options: {
  readonly aliases: readonly string[];
  readonly definition: string;
  readonly name: string;
  readonly usageContexts: readonly string[];
}): string {
  const { aliases, definition, name, usageContexts } = options;

  const aliasLine = aliases.length > 0
    ? `\nAlso known as: ${aliases.join(", ")}`
    : "";

  const contextBlock = usageContexts.length > 0
    ? usageContexts
      .slice(0, 10)
      .map((ctx, i) => `${i + 1}. "${ctx}"`)
      .join("\n")
    : "(no usage examples available)";

  return `Improve the definition for this Pokémon TCG term:

Term: ${name}${aliasLine}
Current definition: ${definition}

Usage examples from real TCG content:
${contextBlock}

Write an improved definition that synthesizes the meaning from all usage contexts above. Be specific to Pokémon TCG — not generic card game terms.`;
}
