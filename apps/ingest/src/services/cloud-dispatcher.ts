import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import { CloudTasksClient } from "@google-cloud/tasks";
import { Effect } from "effect";

import type { DispatchResult } from "./dispatcher.js";

import { EnqueueError } from "../errors.js";
import { Dispatcher } from "./dispatcher.js";

/**
 * Maps a source name to the upstream-website queue that should handle its work.
 * Grouped by the actual website being hit (rate limit boundary).
 *
 * IMPORTANT: Every registered source MUST have an entry here.
 * Unknown sources fail loudly at dispatch time — no silent fallback.
 */
export const SOURCE_TO_QUEUE_KEY: Record<string, string> = {
  "limitless-decklists": "QUEUE_LIMITLESS",
  "limitless-matchups": "QUEUE_LIMITLESS",
  "limitless-meta": "QUEUE_LIMITLESS",
  "limitless-play-decklists": "QUEUE_LIMITLESS",
  "limitless-tournaments": "QUEUE_LIMITLESS",
  "pokebeach-articles": "QUEUE_POKEBEACH",
  "pokegym-articles": "QUEUE_POKEGYM",
  "pokemon-news": "QUEUE_BROWSER",
  "pokemon-rules": "QUEUE_BROWSER",
  "pokemoncard-articles": "QUEUE_BROWSER",
  "reddit-posts": "QUEUE_REDDIT",
  "rss-feeds": "QUEUE_RSS",
  tcgdex: "QUEUE_TCGDEX",
  "tcgplayer-articles": "QUEUE_BROWSER",
  twitter: "QUEUE_BROWSER",
  "youtube-community": "QUEUE_YOUTUBE",
  "youtube-creators": "QUEUE_YOUTUBE",
  "youtube-vods": "QUEUE_YOUTUBE",
};

/**
 * Cloud Tasks dispatcher — enqueues work units as HTTP tasks targeting /work.
 *
 * Requires env vars:
 *   QUEUE_TCGDEX, QUEUE_LIMITLESS, QUEUE_YOUTUBE, QUEUE_POKEBEACH,
 *   QUEUE_POKEGYM, QUEUE_REDDIT, QUEUE_BROWSER, QUEUE_RSS — full queue paths
 *   per upstream website
 *   INGEST_SERVICE_URL — base URL of the ingest Cloud Run service
 */
export const makeCloudDispatcher = (args: {
  queuePaths: Record<string, string>;
  serviceAccountEmail: string;
  serviceUrl: string;
}) =>
  Dispatcher.of({
    dispatch: (source: string, runId: string, units: readonly WorkUnit[]) =>
      Effect.gen(function* () {
        const queueKey = SOURCE_TO_QUEUE_KEY[source];
        if (!queueKey) {
          return yield* Effect.fail(
            new EnqueueError({
              cause: new Error(`Source "${source}" has no queue mapping in SOURCE_TO_QUEUE_KEY`),
              message: `No queue mapping for source "${source}"`,
              taskId: source,
            })
          );
        }
        const queuePath = args.queuePaths[queueKey];
        if (!queuePath) {
          return yield* Effect.fail(
            new EnqueueError({
              cause: new Error(`No queue configured for source "${source}" (key: ${queueKey})`),
              message: `No queue path for ${queueKey}`,
              taskId: source,
            })
          );
        }

        const client = new CloudTasksClient();

        const enqueueUnit = (unit: WorkUnit) =>
          Effect.tryPromise({
            catch: (cause) =>
              new EnqueueError({
                cause,
                message: `Failed to enqueue ${unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
                taskId: unit.id,
              }),
            try: () =>
              client.createTask({
                parent: queuePath,
                task: {
                  httpRequest: {
                    body: Buffer.from(
                      JSON.stringify({ runId, source, unit })
                    ).toString("base64"),
                    headers: { "Content-Type": "application/json" },
                    httpMethod: "POST",
                    oidcToken: {
                      audience: args.serviceUrl,
                      serviceAccountEmail: args.serviceAccountEmail,
                    },
                    url: `${args.serviceUrl}/work`,
                  },
                },
              }),
          }).pipe(Effect.either);

        const results = yield* Effect.all(
          units.map(enqueueUnit),
          { concurrency: 100 },
        );

        const errors: string[] = [];
        const failedUnitIds: string[] = [];
        let dispatched = 0;
        let failed = 0;
        for (let i = 0; i < results.length; i++) {
          const result = results[i];
          if (result._tag === "Right") {
            dispatched++;
          } else {
            failed++;
            failedUnitIds.push(units[i].id);
            errors.push(result.left.message);
          }
        }

        yield* Effect.log(
          `[${source}] Cloud dispatch complete: ${dispatched} enqueued, ${failed} failed (queue: ${queueKey})`
        );

        return { dispatched, errors, failed, failedUnitIds } satisfies DispatchResult;
      }),
  });
