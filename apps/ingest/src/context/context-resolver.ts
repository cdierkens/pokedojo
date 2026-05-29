/**
 * Context Resolver — Effect service that:
 * 1. Fetches decklists from BigQuery (by tournament_id + player names)
 * 2. Hydrates them with full card metadata (optional, graceful degradation)
 * 3. Formats the context document (decklists + glossary + nicknames)
 * 4. Creates a Vertex AI context cache
 * 5. Returns the cache name for use by subsequent passes
 *
 * Called once per pipeline run, after Pass 0 (extraction) produces match metadata.
 */
import { Context, Data, Effect, Layer } from "effect";

import type { GeminiServiceApi } from "../summarize/gemini.js";
import type { DecklistContext, HydratedDecklistCard } from "./format-context.js";

import { formatContextDocument } from "./format-context.js";
import { TCG_GLOSSARY } from "./tcg-glossary.js";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export interface ContextResolverApi {
  /**
   * Clean up the context cache after a pipeline run.
   */
  readonly cleanup: (options: {
    readonly cacheName: string;
    readonly llm: GeminiServiceApi;
  }) => Effect.Effect<void, ContextCacheError>;

  /**
   * Resolve context for a match: fetch decklists, format, and cache.
   * Returns the Vertex AI cache name.
   */
  readonly resolveContext: (options: {
    readonly displayName: string;
    readonly llm: GeminiServiceApi;
    readonly player1: string;
    readonly player2: string;
    readonly tournamentId: string;
  }) => Effect.Effect<
    { readonly cacheName: string; readonly decklistA: DecklistContext; readonly decklistB: DecklistContext },
    ContextCacheError | DecklistNotFoundError
  >;
}

export interface DecklistCard {
  readonly cardId: string;
  readonly count: number;
  readonly name: string;
  readonly set: string;
}

// ---------------------------------------------------------------------------
// Decklist Source (dependency — injected via Layer)
// ---------------------------------------------------------------------------

export interface DecklistSourceApi {
  readonly fetchDecklists: (options: {
    readonly player1: string;
    readonly player2: string;
    readonly tournamentId: string;
  }) => Effect.Effect<
    { readonly deckA: readonly DecklistCard[]; readonly deckB: readonly DecklistCard[] },
    DecklistNotFoundError
  >;
}

export class ContextCacheError extends Data.TaggedError("ContextCacheError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export class ContextResolver extends Context.Tag("ContextResolver")<
  ContextResolver,
  ContextResolverApi
>() {}

// ---------------------------------------------------------------------------
// Context Resolver Service
// ---------------------------------------------------------------------------

export class DecklistNotFoundError extends Data.TaggedError("DecklistNotFoundError")<{
  readonly message: string;
  readonly player?: string;
  readonly tournamentId?: string;
}> {}

export class DecklistSource extends Context.Tag("DecklistSource")<
  DecklistSource,
  DecklistSourceApi
>() {}

// ---------------------------------------------------------------------------
// System instruction for cached context
// ---------------------------------------------------------------------------

const SYSTEM_INSTRUCTION = `You are an expert Pokémon TCG analyst. You are given authoritative card data for a specific tournament match. 

CRITICAL RULES:
1. ONLY reference cards that appear in the provided decklists
2. Use exact card IDs and set codes from the decklists — NEVER guess or hallucinate
3. If you cannot identify a card from the video, say "unidentified card" rather than guessing
4. Use the glossary terms correctly in your analysis
5. When commentary uses nicknames, map them to the canonical card names provided`;

// ---------------------------------------------------------------------------
// Live implementation
// ---------------------------------------------------------------------------

function hydrateDecklistCards(cards: readonly DecklistCard[]): readonly HydratedDecklistCard[] {
  // For now, pass through without hydration — full metadata will come from
  // CardRepository integration in a follow-up task
  return cards.map((c) => ({
    cardId: c.cardId,
    count: c.count,
    name: c.name,
    set: c.set,
  }));
}

export const ContextResolverLive: Layer.Layer<ContextResolver, never, DecklistSource> =
  Layer.effect(
    ContextResolver,
    Effect.gen(function* () {
      const decklistSource = yield* DecklistSource;

      const resolveContext: ContextResolverApi["resolveContext"] = (options) =>
        Effect.gen(function* () {
          // 1. Fetch raw decklists from BQ
          const { deckA, deckB } = yield* decklistSource.fetchDecklists({
            player1: options.player1,
            player2: options.player2,
            tournamentId: options.tournamentId,
          }).pipe(
            Effect.mapError((e) => e),
          );

          // 2. Hydrate with card metadata (graceful — uses raw data if hydration unavailable)
          const hydratedA = hydrateDecklistCards(deckA);
          const hydratedB = hydrateDecklistCards(deckB);

          const decklistA: DecklistContext = { cards: hydratedA, player: options.player1 };
          const decklistB: DecklistContext = { cards: hydratedB, player: options.player2 };

          // 3. Format context document
          const contextDocument = formatContextDocument({
            decklistA,
            decklistB,
            glossary: TCG_GLOSSARY,
          });

          // 4. Create Vertex AI context cache
          const cacheName = yield* options.llm.createContextCache({
            contents: contextDocument,
            displayName: options.displayName,
            model: "gemini-2.5-flash",
            systemInstruction: SYSTEM_INSTRUCTION,
            ttlSeconds: 3600,
          }).pipe(
            Effect.mapError((e) =>
              new ContextCacheError({ cause: e, message: `Failed to create context cache: ${e.message}` }),
            ),
          );

          return { cacheName, decklistA, decklistB };
        });

      const cleanup: ContextResolverApi["cleanup"] = (options) =>
        options.llm.deleteContextCache({ cacheName: options.cacheName }).pipe(
          Effect.mapError((e) =>
            new ContextCacheError({ cause: e, message: `Failed to delete context cache: ${e.message}` }),
          ),
        );

      return { cleanup, resolveContext } satisfies ContextResolverApi;
    }),
  );
