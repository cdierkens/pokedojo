/**
 * Context Grounding Hook — concrete implementation that bridges:
 * - Title parser (extracts player names from YouTube video title)
 * - Video metadata lookup (fetches tournamentId from Firestore)
 * - ContextResolver service (fetches decklists, creates Vertex AI cache)
 *
 * This is the implementation of ContextGroundingHook from registry.ts.
 * It accepts a ContextResolverApi directly (no Effect DI needed).
 */
import { Effect } from "effect";

import type { ContextGroundingHook } from "../pipeline/registry.js";
import type { GeminiServiceApi } from "../summarize/gemini.js";

import { ContextResolver, type ContextResolverApi } from "./context-resolver.js";
import { type DecklistFirestoreClientApi } from "./decklist-source-firestore.js";
import { parsePlayersFromTitle } from "./title-parser.js";

/**
 * Creates a ContextGroundingHook.
 * Takes ContextResolverApi + optional FirestoreClientApi for video metadata lookup.
 */
export function makeContextGroundingHookFrom(
  resolver: ContextResolverApi,
  firestoreClient?: DecklistFirestoreClientApi,
): ContextGroundingHook {
  let capturedLlm: GeminiServiceApi | null = null;

  const resolve: ContextGroundingHook["resolve"] = (opts) =>
    Effect.gen(function* () {
      const parsed = parsePlayersFromTitle(opts.title);
      if (!parsed) {
        return yield* Effect.fail(
          new Error(`Cannot parse player names from title: "${opts.title}"`),
        );
      }

      capturedLlm = opts.llm;

      // Look up tournamentId from Firestore videos collection
      let tournamentId = "";
      if (firestoreClient && opts.itemId) {
        const videoMeta = yield* Effect.catchAll(
          firestoreClient.getVideoMetadata(opts.itemId),
          () => Effect.succeed(null),
        );
        if (videoMeta?.tournamentId) {
          tournamentId = videoMeta.tournamentId;
          yield* Effect.logInfo(
            `Context grounding: resolved tournamentId="${tournamentId}" for video ${opts.itemId}`,
          );
        }
      }

      const result = yield* Effect.mapError(
        resolver.resolveContext({
          displayName: opts.displayName,
          llm: opts.llm,
          player1: parsed.player1,
          player2: parsed.player2,
          tournamentId,
        }),
        (err) => new Error(err.message),
      );

      return result.cacheName;
    });

  const cleanup: ContextGroundingHook["cleanup"] = (cacheName) =>
    Effect.gen(function* () {
      if (!capturedLlm) {
        yield* Effect.logWarning("Context grounding cleanup called without prior resolve — skipping");
        return;
      }
      yield* Effect.mapError(
        resolver.cleanup({ cacheName, llm: capturedLlm }),
        (err) => new Error(err.message),
      );
    });

  return { cleanup, resolve };
}

/**
 * Creates a ContextGroundingHook by reading ContextResolver from the Effect context.
 * Use this when the resolver is provided via Layers (e.g. in the pipeline worker).
 */
export const makeContextGroundingHook = (): Effect.Effect<ContextGroundingHook, never, ContextResolver> =>
  Effect.gen(function* () {
    const resolver = yield* ContextResolver;
    return makeContextGroundingHookFrom(resolver);
  });
