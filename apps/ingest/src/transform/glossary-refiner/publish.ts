import type { GlossaryDoc } from "@pokedojo/types";

import { Effect } from "effect";

import type { AggregatedTerm } from "./aggregate-terms.js";
import type { DefinitionResult } from "./pass-definition.js";

import { isRetiredGlossaryTerm, normalizeGlossaryKey } from "../../context/glossary-hygiene.js";

// ---------------------------------------------------------------------------
// Minimal interface for the queries we need (avoids coupling to full service)
// ---------------------------------------------------------------------------

interface GlossaryQueriesSubset {
  readonly batchUpsert: (terms: GlossaryDoc[]) => Effect.Effect<number, unknown>;
  readonly list: (opts?: { readonly category?: string; readonly limit?: number }) => Effect.Effect<GlossaryDoc[], unknown>;
}

/**
 * Apply improved definitions to Firestore terms.
 * Promotes confidence from "extracted" → "draft", sets definedBy: "llm".
 * Skips curated/verified terms (should already be filtered, but defense-in-depth).
 */
export function publishDefinedTerms(
  results: readonly DefinitionResult[],
  existingTerms: readonly GlossaryDoc[],
  queries: GlossaryQueriesSubset,
): Effect.Effect<number, unknown> {
  return Effect.gen(function* () {
    if (results.length === 0) return 0;

    const existingMap = new Map(existingTerms.map((doc) => [doc.id, doc]));
    const now = new Date().toISOString();
    const toUpsert: GlossaryDoc[] = [];

    for (const result of results) {
      if (isRetiredGlossaryTerm(result.termId)) {
        yield* Effect.logDebug(`[glossary-define] Skipping retired term: ${result.termId}`);
        continue;
      }

      const existing = existingMap.get(result.termId);
      if (!existing) {
        yield* Effect.logWarning(`[glossary-define] Term ${result.termId} not found in existing terms, skipping`);
        continue;
      }

      if (existing.confidence === "curated" || existing.confidence === "verified") {
        yield* Effect.logDebug(`[glossary-define] Skipping protected term: ${result.termId}`);
        continue;
      }

      toUpsert.push({
        ...existing,
        confidence: "draft",
        definedBy: "llm",
        definition: result.definition,
        lastRefinedAt: now,
        related: Array.from(new Set([...existing.related, ...result.relatedTerms])),
      });
    }

    if (toUpsert.length === 0) return 0;

    const count = yield* queries.batchUpsert(toUpsert);
    yield* Effect.logInfo(`[glossary-define] Promoted ${count} terms to draft`);
    return count;
  });
}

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
    const curatedLookup = buildCuratedLookup(existing);
    const now = new Date().toISOString();
    const upserts = new Map<string, GlossaryDoc>();

    for (const term of aggregated) {
      const existingDoc = existingMap.get(resolveExistingId(term, curatedLookup));
      const protectedDoc =
        existingDoc?.confidence === "curated" || existingDoc?.confidence === "verified"
          ? existingDoc
          : undefined;

      if (
        !protectedDoc &&
        (isRetiredGlossaryTerm(term.id) ||
          isRetiredGlossaryTerm(term.name) ||
          term.aliases.some((alias) => isRetiredGlossaryTerm(alias)))
      ) {
        yield* Effect.logDebug(`[glossary-refiner] Skipping retired term: ${term.id}`);
        continue;
      }

      if (protectedDoc) {
        const current = upserts.get(protectedDoc.id) ?? protectedDoc;
        upserts.set(protectedDoc.id, {
          ...current,
          frequency: current.frequency + term.frequency,
          lastRefinedAt: now,
          sourceRefs: [...current.sourceRefs, ...term.sourceRefs],
          usageContexts: [...current.usageContexts, ...term.usageContexts].slice(0, 20),
        });
      } else if (existingDoc) {
        const current = upserts.get(existingDoc.id) ?? existingDoc;
        upserts.set(existingDoc.id, {
          ...current,
          aliases: Array.from(new Set([...current.aliases, ...term.aliases])),
          categories: term.categories.length > 0 ? term.categories : current.categories,
          definition: term.definition.length > current.definition.length ? term.definition : current.definition,
          frequency: current.frequency + term.frequency,
          lastRefinedAt: now,
          sourceRefs: [...current.sourceRefs, ...term.sourceRefs],
          usageContexts: [...current.usageContexts, ...term.usageContexts].slice(0, 20),
        });
      } else {
        upserts.set(term.id, {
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

    const count = yield* queries.batchUpsert([...upserts.values()]);
    yield* Effect.logInfo(`[glossary-refiner] Published ${count} terms to Firestore`);
    return count;
  });
}

// ---------------------------------------------------------------------------
// Publish
// ---------------------------------------------------------------------------

function buildCuratedLookup(terms: readonly GlossaryDoc[]): Map<string, string> {
  const lookup = new Map<string, string>();
  for (const term of terms) {
    if (term.confidence !== "curated" && term.confidence !== "verified") continue;
    lookup.set(normalizeGlossaryKey(term.name), term.id);
    for (const alias of term.aliases) {
      const key = normalizeGlossaryKey(alias);
      if (!lookup.has(key)) lookup.set(key, term.id);
    }
  }
  return lookup;
}

// ---------------------------------------------------------------------------
// Publish Definitions (Pass 2)
// ---------------------------------------------------------------------------

function resolveExistingId(
  term: AggregatedTerm,
  curatedLookup: ReadonlyMap<string, string>,
): string {
  for (const candidate of [term.name, ...term.aliases]) {
    const curatedId = curatedLookup.get(normalizeGlossaryKey(candidate));
    if (curatedId) return curatedId;
  }
  return term.id;
}
