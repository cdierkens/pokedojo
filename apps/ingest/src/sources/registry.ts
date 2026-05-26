import type { Source } from "@pokedojo/ingest-framework/src/source.js";

import { UnknownSourceError } from "@pokedojo/ingest-framework";
import { Context, Effect, Layer } from "effect";

/**
 * SourceRegistry — maps source identifiers to Source implementations.
 *
 * Design:
 * - Effect Layer composition (DI-native)
 * - Sources receive deps at construction time (closure capture)
 * - Factory pattern: `makeTcgdexCardSource({ bqIngest })` 
 * - Keeps Source interface simple: no R parameter
 */
export class SourceRegistry extends Context.Tag("SourceRegistry")<
  SourceRegistry,
  {
    readonly get: (source: string) => Effect.Effect<Source, UnknownSourceError>;
  }
>() {}

/**
 * Create a SourceRegistry from a map of source ID → Source.
 */
export const makeSourceRegistry = (sources: Record<string, Source>) =>
  Layer.succeed(
    SourceRegistry,
    SourceRegistry.of({
      get: (source: string) =>
        Effect.gen(function* () {
          const impl = sources[source];
          if (!impl) {
            return yield* Effect.fail(
              new UnknownSourceError({
                message: `Unknown source: ${source}`,
                source,
              })
            );
          }
          return impl;
        }),
    })
  );
