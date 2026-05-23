import { Effect } from "effect";

import type { OutputItem, WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import { BatchLoader } from "@pokedojo/ingest-framework/src/batch-loader.js";
import {
  DiscoverError,
  type FetchError,
  type FirestorePermissionError,
  type LoadError,
  type TransformError,
} from "@pokedojo/ingest-framework/src/errors.js";
import {
  TCGDEX_TO_LIVE,
} from "@pokedojo/ingest-framework/src/set-mapping.js";
import { tcgdexCardsSource } from "@pokedojo/ingest-framework/src/adapters/tcgdex-cards.js";

// --- Types ---

export interface CardResult {
  readonly cardId: string;
  readonly outputs: readonly OutputItem[];
}

// --- Source instance ---

const source = tcgdexCardsSource();

// --- Core functions ---

/**
 * Discover all card WorkUnits from TCGdex.
 * Pure Effect — no HTTP, no queue concerns.
 */
export const discoverCards = (): Effect.Effect<
  ReadonlyArray<WorkUnit>,
  DiscoverError
> =>
  Effect.tryPromise({
    catch: (cause) =>
      new DiscoverError({
        cause,
        message: `Failed to discover cards: ${cause instanceof Error ? cause.message : String(cause)}`,
        source: "tcgdex-cards",
      }),
    try: async () => {
      const baseUrl = source.config.baseUrl;

      // 1. Fetch all sets
      const setsRes = await fetch(`${baseUrl}/sets`);
      if (!setsRes.ok) {
        throw new Error(`TCGdex sets endpoint returned ${setsRes.status}`);
      }
      const sets: Array<{ id: string; name: string }> = await setsRes.json();
      const mappedSets = sets.filter((s) => TCGDEX_TO_LIVE[s.id] !== undefined);

      // 2. For each mapped set, fetch card stubs to get IDs
      const workUnits: WorkUnit[] = [];
      for (const set of mappedSets) {
        const setRes = await fetch(`${baseUrl}/sets/${set.id}`);
        if (!setRes.ok) {
          throw new Error(`TCGdex set ${set.id} returned ${setRes.status}`);
        }
        const setData: { cards: Array<{ id: string; localId: string; name: string }> } = await setRes.json();

        for (const card of setData.cards) {
          workUnits.push({
            id: card.id,
            metadata: {
              localId: card.localId,
              name: card.name,
              setId: set.id,
              setName: set.name,
            },
          });
        }
      }

      return workUnits;
    },
  });

/**
 * Fetch, transform, and load a single card.
 * Pure Effect — errors propagate as typed failures.
 */
export const fetchAndLoad = (
  unit: WorkUnit
): Effect.Effect<
  CardResult,
  FetchError | FirestorePermissionError | LoadError | TransformError,
  BatchLoader
> =>
  Effect.gen(function* () {
    const loader = yield* BatchLoader;

    // Fetch raw card from TCGdex
    const card = yield* source.fetch(unit);

    // Transform to OutputItems
    const outputs = yield* source.transform(card, unit);

    // Load to Firestore (single card = small batch)
    if (outputs.length > 0) {
      const loadResult = yield* loader.loadItems(outputs);
      if (loadResult.failed > 0) {
        // Errors are already tracked in loadResult
        // Log but don't fail the whole unit — partial writes are acceptable
        yield* Effect.logWarning(
          `Card ${unit.id}: ${loadResult.failed} items failed to write`
        );
      }
    }

    return { cardId: unit.id, outputs };
  });
