import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import { TrackerTokenStoreLive } from "@pokedojo/db";
import { Effect, Layer } from "effect";
import { data } from "react-router";

import {
  connectActionStatus,
  crossSiteRefused,
  trackerConnectAction,
  trackerConnectLoader,
} from "~/features/tracker-sync/connect-actions";
import { getVerifiedIdentityStrict, IdentityVerifierLive } from "~/lib/auth/identity.server";
import { isSameOrigin } from "~/lib/auth/session-handler.server";
import { requireFlag } from "~/lib/feature-flags.server";
import { runAction, runLoader } from "~/lib/run-effect";

const ConnectLayer = Layer.merge(IdentityVerifierLive, TrackerTokenStoreLive);

export async function action({ request }: ActionFunctionArgs) {
  await requireFlag("tracker-sync", request);
  if (!isSameOrigin(request)) return data(crossSiteRefused, { status: connectActionStatus(crossSiteRefused) });
  const form = await request.formData();
  const result = await runAction(
    getVerifiedIdentityStrict(request).pipe(
      Effect.flatMap((identity) =>
        trackerConnectAction({ form, identity, now: Date.now(), origin: new URL(request.url).origin }),
      ),
      Effect.provide(ConnectLayer),
    ),
    { errorMap: { TrackerTokenStoreError: 503 }, spanName: "tracker.connect.action" },
  );
  return data(result, { status: connectActionStatus(result) });
}

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("tracker-sync", request);
  return runLoader(
    getVerifiedIdentityStrict(request).pipe(Effect.flatMap(trackerConnectLoader), Effect.provide(ConnectLayer)),
    { errorMap: { TrackerTokenStoreError: 503 }, spanName: "tracker.connect.loader" },
  );
}
