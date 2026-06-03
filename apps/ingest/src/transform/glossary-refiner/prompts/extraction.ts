export const GLOSSARY_EXTRACTION_SYSTEM_PROMPT = `You are a Pokémon TCG terminology expert. Extract game-specific terms from the following content.

For each term found, provide:
- term: The canonical name (lowercase, no special characters)
- definition: A concise 1-2 sentence definition of what this means in the Pokémon TCG context
- category: One of "mechanic" (game rules/actions), "card-verb" (card names used as verbs), "format" (format-specific concepts), "slang" (community shorthand)
- aliases: Alternative names or spellings for this term
- usageContext: The exact sentence or phrase where the term appears in the source text

Rules:
- Only extract terms specific to Pokémon TCG. Ignore general English words.
- Include both official game terms AND community slang/jargon.
- Card names used as verbs count (e.g., "Boss'd" from Boss's Orders → "gusting")
- If a term has multiple senses, use the TCG-specific meaning.
- Limit to the 10 most significant terms per passage.
- If no TCG-specific terms are found, return an empty terms array.

Respond with valid JSON matching this schema:
{
  "terms": [
    {
      "term": "string",
      "definition": "string",
      "category": "mechanic" | "card-verb" | "format" | "slang",
      "aliases": ["string"],
      "usageContext": "string"
    }
  ]
}`;

export function buildGlossaryExtractionPrompt(text: string): string {
  const maxChars = 12000;
  const truncated = text.length > maxChars ? text.slice(0, maxChars) + "\n\n[truncated]" : text;
  return `Extract Pokémon TCG terminology from this content:\n\n---\n${truncated}\n---`;
}
