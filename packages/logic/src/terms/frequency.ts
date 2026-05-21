/* eslint-disable @typescript-eslint/consistent-type-assertions -- Partial<GlossaryTerm> to GlossaryTerm */
import type { GlossaryTerm } from "@pokedojo/types";

export function calculateWeights(terms: Partial<GlossaryTerm>[]): GlossaryTerm[] {
  if (terms.length === 0) return [];

  const maxFreq = Math.max(...terms.map((t) => t.frequency ?? 0));

  return terms.map((term) => {
    const freq = term.frequency ?? 0;
    const weight = maxFreq === 0 ? 0 : freq / maxFreq;
    return {
      ...term,
      weight: Math.round(weight * 100) / 100,
    } as GlossaryTerm; // eslint-disable-line @typescript-eslint/consistent-type-assertions
  });
}

export function mergeTermEntries(
  existing: GlossaryTerm[],
  newEntries: GlossaryTerm[],
): GlossaryTerm[] {
  const merged = new Map<string, GlossaryTerm>();

  for (const term of existing) {
    merged.set(term.id, { ...term });
  }

  for (const newTerm of newEntries) {
    const existingTerm = merged.get(newTerm.id);
    if (existingTerm) {
      const combinedFreq = (existingTerm.frequency ?? 0) + (newTerm.frequency ?? 0);
      const existingKeys = new Set(existingTerm.sourceRefs.map((s) => `${s.source}:${s.url}`));
      const uniqueNewRefs = newTerm.sourceRefs.filter(
        (s) => !existingKeys.has(`${s.source}:${s.url}`),
      );
      merged.set(newTerm.id, {
        ...existingTerm,
        frequency: combinedFreq,
        sourceRefs: [...existingTerm.sourceRefs, ...uniqueNewRefs],
        weight: 0,
      });
    } else {
      merged.set(newTerm.id, { ...newTerm });
    }
  }

  return calculateWeights(Array.from(merged.values()));
}
