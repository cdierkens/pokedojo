import type { GlossarySourceRef } from "@pokedojo/types";

import type { GlossaryExtractionOutput } from "./pass-extraction.js";

// ---------------------------------------------------------------------------
// Aggregated term shape (ready for Firestore publish)
// ---------------------------------------------------------------------------

export interface AggregatedTerm {
  readonly aliases: string[];
  readonly categories: ("card-verb" | "format" | "mechanic" | "slang")[];
  readonly definition: string;
  readonly frequency: number;
  readonly id: string;
  readonly name: string;
  readonly sourceRefs: GlossarySourceRef[];
  readonly usageContexts: string[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Merge extracted terms across multiple outputs into unique terms
 * with accumulated frequency, aliases, and source references.
 */
export function aggregateExtractedTerms(
  outputs: readonly GlossaryExtractionOutput[],
): AggregatedTerm[] {
  const termMap = new Map<string, {
    aliases: Set<string>;
    categories: Set<"card-verb" | "format" | "mechanic" | "slang">;
    definition: string;
    frequency: number;
    name: string;
    sourceRefs: GlossarySourceRef[];
    usageContexts: string[];
  }>();

  for (const output of outputs) {
    for (const term of output.terms) {
      const id = slugify(term.term);
      const existing = termMap.get(id);

      if (existing) {
        existing.frequency += 1;
        existing.categories.add(term.category);
        for (const alias of term.aliases) {
          existing.aliases.add(alias.toLowerCase());
        }
        existing.usageContexts.push(term.usageContext);
        existing.sourceRefs.push({
          contentType: "extracted",
          excerpt: term.usageContext,
          retrievedAt: output.extracted_at,
          source: output.source,
        });
      } else {
        const aliases = new Set(term.aliases.map((a) => a.toLowerCase()));
        termMap.set(id, {
          aliases,
          categories: new Set([term.category]),
          definition: term.definition,
          frequency: 1,
          name: term.term,
          sourceRefs: [{
            contentType: "extracted",
            excerpt: term.usageContext,
            retrievedAt: output.extracted_at,
            source: output.source,
          }],
          usageContexts: [term.usageContext],
        });
      }
    }
  }

  return Array.from(termMap.entries()).map(([id, data]) => ({
    aliases: Array.from(data.aliases),
    categories: Array.from(data.categories),
    definition: data.definition,
    frequency: data.frequency,
    id,
    name: data.name,
    sourceRefs: data.sourceRefs,
    usageContexts: data.usageContexts,
  }));
}

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

function slugify(str: string): string {
  return str
    .toLowerCase()
    .replace(/['']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
