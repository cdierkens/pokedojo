/**
 * Shared test helpers for GeminiService mocks.
 * Provides no-op stubs for cache methods that tests don't exercise.
 */
import { Effect } from "effect";

import type { GeminiServiceApi } from "../summarize/gemini.js";

/**
 * No-op cache method stubs for test mocks that only care about
 * generateContent/generateJson.
 */
export const geminiCacheStubs: Pick<
  GeminiServiceApi,
  "createContextCache" | "deleteContextCache" | "generateWithCache"
> = {
  createContextCache: () => Effect.succeed("projects/test/locations/us-central1/cachedContents/test-cache-id"),
  deleteContextCache: () => Effect.void,
  generateWithCache: () => Effect.succeed("cached response"),
};
