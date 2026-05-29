/**
 * Context Grounding Hook — concrete implementation that bridges:
 * - Title parser (extracts player names from YouTube video title)
 * - ContextResolver service (fetches decklists, creates Vertex AI cache)
 *
 * This is the implementation of ContextGroundingHook from registry.ts.
 * It accepts a ContextResolverApi directly (no Effect DI needed).
 */
import { Effect } from "effect";

import type { GeminiServiceApi } from "../summarize/gemini.js";
import type { ContextGroundingHook } from "../pipeline/registry.js";

import { type ContextResolverApi, ContextResolver } from "./context-resolver.js";
import { parsePlayersFromTitle } from "./title-parser.js";

/**
 * Creates a ContextGroundingHook.
 * Overload 1: Takes ContextResolverApi directly (for static registration).
 * Overload 2: Reads ContextResolver from Effect context (for dynamic use).
 */
export function makeContextGroundingHookFrom(resolver: ContextResolverApi): ContextGroundingHook {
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

      const result = yield* Effect.mapError(
        resolver.resolveContext({
          displayName: opts.displayName,
          llm: opts.llm,
          player1: parsed.player1,
          player2: parsed.player2,
          tournamentId: "",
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
