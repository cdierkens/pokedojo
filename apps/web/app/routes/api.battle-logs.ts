import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer, hashTrackerToken, SyncedLogStoreLive, TrackerTokenStoreLive } from "@pokedojo/db";
import { isWellFormedTrackerToken } from "@pokedojo/logic";
import { Effect, Option } from "effect";

import type { ReceiveBattleLogError } from "~/features/tracker-sync/receive-battle-log";

import { receiveBattleLog } from "~/features/tracker-sync/receive-battle-log";
import { receiveErrorResponse, receiveSuccessResponse } from "~/features/tracker-sync/receive-response";
import { readBearerToken } from "~/features/tracker-sync/require-tracker-token";
import { requireFlag } from "~/lib/feature-flags.server";
import { TracingRuntime } from "~/lib/tracing.server";

/** PTCGL Tracker log-sync receiver. Bearer-token auth only; never reads the session cookie. */

const methodNotAllowed = () => new Response("Method Not Allowed", { headers: { Allow: "POST" }, status: 405 });

const rejectionReason = (error: ReceiveBattleLogError): string =>
  "reason" in error && typeof error.reason === "string" ? error.reason : error._tag;

export const rejectionLogLine = (request: Pick<Request, "headers">, error: ReceiveBattleLogError): string => {
  const token = readBearerToken(request.headers);
  const tokenId = Option.match(token, {
    onNone: () => null,
    onSome: (value) => (isWellFormedTrackerToken(value) ? hashTrackerToken(value) : null),
  });
  const status = receiveErrorResponse(error).status;
  return `tracker-sync: rejected status=${status} error=${error._tag} reason=${rejectionReason(error)} tokenId=${tokenId ?? "none"}`;
};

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
