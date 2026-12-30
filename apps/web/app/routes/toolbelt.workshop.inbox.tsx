import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import {
  ArchetypeProfileQueries,
  ArchetypeProfileQueriesLayer,
  FormatWindowQueriesLayer,
  SyncedLogStoreLive,
  TrackerTokenStoreLive,
  WorkspaceStoreLive,
} from "@pokedojo/db";
import { Cause, Effect, Layer, Option } from "effect";
import { data, useLoaderData } from "react-router";

import type { WorkspaceLoad } from "~/lib/workshop.server";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { inboxAction, inboxActionStatus, inboxFailure, recoverInboxUnavailable } from "~/features/workshop/inbox-actions";
import { EMPTY_INBOX, type InboxData, loadInbox } from "~/features/workshop/inbox-loader";
import { InboxPage } from "~/features/workshop/InboxPage";
import { type CurrentFormatWindow, loadCurrentFormatWindow } from "~/features/workshop/loaders";
import { useWorkspaceSession } from "~/features/workshop/useWorkspaceSession";
import { getVerifiedIdentityStrict, IdentityVerifierLive } from "~/lib/auth/identity.server";
import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { requireFormData } from "~/lib/request-body";
import { runAction, runLoader } from "~/lib/run-effect";
import { authorizeMutation, MAX_MUTATION_BODY_BYTES } from "~/lib/workshop.server";

const loadProfiles = Effect.flatMap(ArchetypeProfileQueries, (queries) => queries.listAll()).pipe(
  Effect.provide(ArchetypeProfileQueriesLayer),
  Effect.mapError((error) => ({ _tag: error._tag, message: `${error.operation}: ${error.cause.message}` })),
);

const storesFor = (uid: string) => Layer.merge(WorkspaceStoreLive(uid), SyncedLogStoreLive(uid));

export async function action({ request }: ActionFunctionArgs) {
  await requireFlag("tracker-sync", request);
  const auth = await authorizeMutation(request);
  if (!auth.ok) {
    const refused = inboxFailure(auth.reason, auth.error);
    return data(refused, { status: inboxActionStatus(refused) });
  }
  const form = await requireFormData(request, MAX_MUTATION_BODY_BYTES);
  const missingWindow: CurrentFormatWindow = { status: "missing", window: null };
  const currentFormatWindow =
    form.get("intent") === "assign-new-deck"
      ? await runLoader(
          loadCurrentFormatWindow().pipe(
            Effect.provide(FormatWindowQueriesLayer),
            Effect.catchAllCause((cause) =>
              Effect.as(
                Effect.logWarning(`workshop: current format window unavailable: ${Cause.pretty(cause)}`),
                missingWindow,
              ),
            ),
          ),
          { spanName: "workshop.inbox.window" },
        )
      : missingWindow;
  const result = await runAction(
    inboxAction({ currentWindow: currentFormatWindow.window, form, loadProfiles }).pipe(
      Effect.provide(storesFor(auth.value)),
      Effect.catchAll(recoverInboxUnavailable),
    ),
    { spanName: "workshop.inbox.action" },
  );
  return data(result, { status: inboxActionStatus(result) });
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/toolbelt/workshop", label: "Back to Workshop" }} />;
}

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("tracker-sync", request);
  const program = getVerifiedIdentityStrict(request).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed<WorkspaceLoad<InboxData>>({ data: EMPTY_INBOX, sessionUid: null }),
        onSome: ({ uid }) =>
          Effect.gen(function* () {
            // Profiles only name archetypes on healed previews; an outage must not hide the Inbox.
            const profiles = yield* loadProfiles.pipe(
              Effect.catchAll((error) => Effect.as(Effect.logWarning(`inbox: archetype profiles unavailable: ${error.message}`), [])),
            );
            const inbox = yield* loadInbox({ profiles, uid }).pipe(
              Effect.provide(Layer.merge(storesFor(uid), TrackerTokenStoreLive)),
            );
            return { data: inbox, sessionUid: uid } satisfies WorkspaceLoad<InboxData>;
          }),
      }),
    ),
    Effect.provide(IdentityVerifierLive),
  );
  return runLoader(program, { errorMap: { SyncedLogStoreError: 503 }, spanName: "workshop.inbox.loader" });
}

export function meta() {
  return buildMeta({
    description: "Battle logs from PTCGL Tracker waiting to be filed into a deck.",
    title: "Workshop Inbox",
    url: `${SITE_URL}/toolbelt/workshop/inbox`,
  });
}

export default function WorkshopInbox() {
  const { data: inbox, sessionUid } = useLoaderData<typeof loader>();
  const sessionStatus = useWorkspaceSession(sessionUid);
  return <InboxPage decks={inbox.decks} rows={inbox.rows} sessionStatus={sessionStatus} />;
}
