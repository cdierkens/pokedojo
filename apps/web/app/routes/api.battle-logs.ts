import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer, SyncedLogStoreLive, TrackerTokenStoreLive } from "@pokedojo/db";
import { Effect } from "effect";

import { receiveBattleLog } from "~/features/tracker-sync/receive-battle-log";
import { receiveErrorResponse, receiveSuccessResponse } from "~/features/tracker-sync/receive-response";
import { rejectionLogLine } from "~/features/tracker-sync/rejection-log-line.server";
import { requireFlag } from "~/lib/feature-flags.server";
import { TracingRuntime } from "~/lib/tracing.server";

/** PTCGL Tracker log-sync receiver. Bearer-token auth only; never reads the session cookie. */

const methodNotAllowed = () => new Response("Method Not Allowed", { headers: { Allow: "POST" }, status: 405 });

const loadProfiles = Effect.flatMap(ArchetypeProfileQueries, (queries) => queries.listAll()).pipe(
  Effect.provide(ArchetypeProfileQueriesLayer),
  Effect.catchAll((error) =>
    Effect.as(Effect.logWarning(`tracker-sync: archetype profiles unavailable: ${error._tag}`), []),
  ),
);

export async function action({ request }: ActionFunctionArgs) {
  await requireFlag("tracker-sync", request);
  if (request.method !== "POST") return methodNotAllowed();
  return TracingRuntime.runPromise(
    receiveBattleLog({ loadProfiles, now: Date.now(), request, storeFor: SyncedLogStoreLive }).pipe(
      Effect.tapError((error) => Effect.logWarning(rejectionLogLine(request, error))),
      Effect.match({ onFailure: receiveErrorResponse, onSuccess: receiveSuccessResponse }),
      Effect.provide(TrackerTokenStoreLive),
      Effect.withSpan("tracker-sync.receive"),
    ),
  );
}

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("tracker-sync", request);
  return methodNotAllowed();
}
