import { GlossaryConcept } from "@pokedojo/types";

export function searchGlossary(concepts: GlossaryConcept[], query: string): GlossaryConcept[] {
  const normalizedQuery = query.toLowerCase().trim();
  if (!normalizedQuery) return concepts;

  return concepts.filter((concept) => {
    return (
      concept.name.toLowerCase().includes(normalizedQuery) ||
      concept.definition.toLowerCase().includes(normalizedQuery) ||
      concept.slang.some((s) => s.toLowerCase().includes(normalizedQuery)) ||
      concept.category.toLowerCase().includes(normalizedQuery)
    );
  });
}
