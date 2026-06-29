import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import { CloudTasksClient } from "@google-cloud/tasks";
import { Effect } from "effect";

import type { DispatchResult } from "./dispatcher.js";

import { EnqueueError } from "../errors.js";
import { Dispatcher } from "./dispatcher.js";

/**
 * Maps a source name to the upstream-website queue that should handle its work.
 * Grouped by the actual website being hit (rate limit boundary).
 */
const SOURCE_TO_QUEUE_KEY: Record<string, string> = {
  "limitless-decklists": "QUEUE_LIMITLESS",
  "limitless-meta": "QUEUE_LIMITLESS",
  "limitless-tournaments": "QUEUE_LIMITLESS",
  "pokebeach-articles": "QUEUE_POKEBEACH",
  "pokemon-com-news": "QUEUE_BROWSER",
  "pokemon-com-rules": "QUEUE_BROWSER",
  "reddit-posts": "QUEUE_REDDIT",
  "tcgdex-cards": "QUEUE_TCGDEX",
  "tcgdex-sets": "QUEUE_TCGDEX",
  "twitter-pokemon": "QUEUE_BROWSER",
  "youtube-community": "QUEUE_YOUTUBE",
  "youtube-vods": "QUEUE_YOUTUBE",
};

/**
 * Cloud Tasks dispatcher — enqueues work units as HTTP tasks targeting /work.
 *
 * Requires env vars:
 *   QUEUE_TCGDEX, QUEUE_LIMITLESS, QUEUE_YOUTUBE, QUEUE_POKEBEACH,
 *   QUEUE_REDDIT, QUEUE_BROWSER — full queue paths per upstream website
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
        const queueKey = SOURCE_TO_QUEUE_KEY[source] ?? "QUEUE_BROWSER";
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
        const errors: string[] = [];
        let dispatched = 0;
        let failed = 0;

        // Enqueue units in parallel batches to stay within Cloud Run timeout.
        // Sequential dispatch of 20k tasks takes >5min; batches of 50 finish in ~60s.
        const DISPATCH_BATCH_SIZE = 50;
        for (let i = 0; i < units.length; i += DISPATCH_BATCH_SIZE) {
          const batch = units.slice(i, i + DISPATCH_BATCH_SIZE);
          const results = yield* Effect.all(
            batch.map((unit) =>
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
              }).pipe(Effect.either)
            ),
            { concurrency: "unbounded" },
          );

          for (const result of results) {
            if (result._tag === "Right") {
              dispatched++;
            } else {
              failed++;
              errors.push(result.left.message);
            }
          }
        }

        yield* Effect.log(
          `[${source}] Cloud dispatch complete: ${dispatched} enqueued, ${failed} failed (queue: ${queueKey})`
        );

        return { dispatched, errors, failed } satisfies DispatchResult;
      }),
  });
