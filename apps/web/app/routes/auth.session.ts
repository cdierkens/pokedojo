import type { ActionFunctionArgs } from "react-router";

import { Effect } from "effect";

import { IdentityVerifierLive } from "~/lib/auth/identity.server";
import { handleSessionRequest } from "~/lib/auth/session-handler.server";

/**
 * Resource route: exchanges a Firebase ID token for an httpOnly session
 * cookie (POST) or clears it (DELETE). See `~/lib/auth/identity.server`.
 */
export function action({ request }: ActionFunctionArgs): Promise<Response> {
  return Effect.runPromise(
    handleSessionRequest(request).pipe(Effect.provide(IdentityVerifierLive)),
  );
}

export function loader(): Response {
  return new Response("Method Not Allowed", { headers: { Allow: "POST, DELETE" }, status: 405 });
}
