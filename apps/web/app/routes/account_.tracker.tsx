import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import { TrackerTokenStoreLive } from "@pokedojo/db";
import { Effect, Layer } from "effect";
import { data, useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import {
  connectActionStatus,
  crossSiteRefused,
  recoverUnavailable,
  trackerConnectAction,
  trackerConnectLoader,
} from "~/features/tracker-sync/connect-actions";
import { TrackerConnectPage } from "~/features/tracker-sync/TrackerConnectPage";
import { getVerifiedIdentityStrict, IdentityVerifierLive } from "~/lib/auth/identity.server";
import { isSameOrigin } from "~/lib/auth/session-handler.server";
import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { requireFormData } from "~/lib/request-body";
import { runAction, runLoader } from "~/lib/run-effect";

const ConnectLayer = Layer.merge(IdentityVerifierLive, TrackerTokenStoreLive);

export default function AccountTracker() {
  const loaderData = useLoaderData<typeof loader>();
  return <TrackerConnectPage {...loaderData} />;
}

export async function action({ request }: ActionFunctionArgs) {
  await requireFlag("tracker-sync", request);
  if (!isSameOrigin(request)) return data(crossSiteRefused, { status: connectActionStatus(crossSiteRefused) });
  const form = await requireFormData(request);
  const result = await runAction(
    getVerifiedIdentityStrict(request).pipe(
      Effect.flatMap((identity) =>
        trackerConnectAction({ form, identity, now: Date.now(), origin: new URL(request.url).origin }),
      ),
      Effect.catchTag("IdentityError", recoverUnavailable),
      Effect.provide(ConnectLayer),
    ),
    { spanName: "tracker.connect.action" },
  );
  return data(result, { status: connectActionStatus(result) });
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/account", label: "Back to account" }} />;
}

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("tracker-sync", request);
  return runLoader(
    getVerifiedIdentityStrict(request).pipe(Effect.flatMap(trackerConnectLoader), Effect.provide(ConnectLayer)),
    { errorMap: { TrackerTokenStoreError: 503 }, spanName: "tracker.connect.loader" },
  );
}

export function meta() {
  return buildMeta({
    description: "Connect PTCGL Tracker so your battle logs sync to PokeDojo.",
    title: "Connect PTCGL Tracker",
    url: `${SITE_URL}/account/tracker`,
  });
}

// Failed actions answer 4xx, and React Router skips revalidation for those by default, leaving the device list stale.
export function shouldRevalidate() {
  return true;
}
