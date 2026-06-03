import type { GlossaryDoc } from "@pokedojo/types";

import { Effect } from "effect";

import type { AggregatedTerm } from "./aggregate-terms.js";

// ---------------------------------------------------------------------------
// Minimal interface for the queries we need (avoids coupling to full service)
// ---------------------------------------------------------------------------

interface GlossaryQueriesSubset {
  readonly batchUpsert: (terms: GlossaryDoc[]) => Effect.Effect<number, unknown>;
  readonly list: (opts?: { readonly category?: string; readonly limit?: number }) => Effect.Effect<GlossaryDoc[], unknown>;
}

// ---------------------------------------------------------------------------
// Publish
// ---------------------------------------------------------------------------

/**
 * Publish aggregated extracted terms to Firestore.
 * Respects human-curated terms: only updates frequency, sourceRefs, usageContexts.
 * New terms get confidence: "extracted".
 */
export function publishGlossaryTerms(
  aggregated: readonly AggregatedTerm[],
  queries: GlossaryQueriesSubset,
): Effect.Effect<number, unknown> {
  return Effect.gen(function* () {
    if (aggregated.length === 0) return 0;

    const existing = yield* queries.list({});
    const existingMap = new Map(existing.map((doc) => [doc.id, doc]));

    const now = new Date().toISOString();
    const toUpsert: GlossaryDoc[] = [];

    for (const term of aggregated) {
      const existingDoc = existingMap.get(term.id);

      if (existingDoc && (existingDoc.confidence === "curated" || existingDoc.confidence === "verified")) {
        // Protected: only update pipeline-writable fields
        toUpsert.push({
          ...existingDoc,
          frequency: existingDoc.frequency + term.frequency,
          lastRefinedAt: now,
          sourceRefs: [...existingDoc.sourceRefs, ...term.sourceRefs],
          usageContexts: [...existingDoc.usageContexts, ...term.usageContexts].slice(0, 20),
        });
      } else if (existingDoc) {
        // Existing draft/extracted: update all fields
        toUpsert.push({
          ...existingDoc,
          aliases: Array.from(new Set([...existingDoc.aliases, ...term.aliases])),
          categories: term.categories.length > 0 ? term.categories : existingDoc.categories,
          definition: term.definition.length > existingDoc.definition.length ? term.definition : existingDoc.definition,
          frequency: existingDoc.frequency + term.frequency,
          lastRefinedAt: now,
          sourceRefs: [...existingDoc.sourceRefs, ...term.sourceRefs],
          usageContexts: [...existingDoc.usageContexts, ...term.usageContexts].slice(0, 20),
        });
      } else {
        // New term
        toUpsert.push({
          aliases: term.aliases,
          categories: term.categories,
          confidence: "extracted",
          contentMode: "plain",
          createdAt: now,
          definition: term.definition,
          frequency: term.frequency,
          id: term.id,
          lastRefinedAt: now,
          name: term.name,
          related: [],
          sourceRefs: term.sourceRefs,
          usageContexts: term.usageContexts.slice(0, 20),
          weight: 0,
        });
      }
    }

    const count = yield* queries.batchUpsert(toUpsert);
    yield* Effect.logInfo(`[glossary-refiner] Published ${count} terms to Firestore`);
    return count;
  });
}
