import { GlossaryConcept } from "@pokedojo/types";

export interface GlossaryConceptWithFrequency extends GlossaryConcept {
  frequency?: number;
  weight?: number;
}

interface ScoredConcept {
  concept: GlossaryConceptWithFrequency;
  score: number;
}

export function searchGlossary(
  concepts: GlossaryConceptWithFrequency[],
  query: string,
): GlossaryConceptWithFrequency[] {
  const normalizedQuery = query.toLowerCase().trim();
  if (!normalizedQuery) {
    return [...concepts].sort((a, b) => {
      const byName = a.name.localeCompare(b.name, "en", { sensitivity: "base" });
      return byName !== 0 ? byName : a.id.localeCompare(b.id);
    });
  }

  const scored: ScoredConcept[] = concepts
    .map((concept): null | ScoredConcept => {
      const nameLower = concept.name.toLowerCase();
      const definitionLower = concept.definition.toLowerCase();
      const categoryLower = concept.category.toLowerCase();
      const aliasesLower = concept.aliases.map((a) => a.toLowerCase());

      let score = 0;

      if (nameLower === normalizedQuery) {
        score += 100;
      } else if (nameLower.includes(normalizedQuery)) {
        score += 50;
      }

      if (aliasesLower.some((a) => a.includes(normalizedQuery))) {
        score += 40;
      }

      if (definitionLower.includes(normalizedQuery)) {
        score += 10;
      }

      if (categoryLower.includes(normalizedQuery)) {
        score += 5;
      }

      if (score === 0) return null;

      const weightBoost = (concept.weight ?? 0) * 20;
      score += weightBoost;

      return { concept, score };
    })
    .filter((s): s is ScoredConcept => s !== null);

  scored.sort((a, b) => b.score - a.score);

  return scored.map((s) => s.concept);
}
