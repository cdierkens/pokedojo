/**
 * Handler behind the `/auth/session` resource route, separated from the
 * route module so tests can drive it with a fake `IdentityVerifier`.
 *
 * POST { idToken } → 204 + Set-Cookie (session established)
 * DELETE           → 204 + Set-Cookie (session cleared)
 *
 * Both mutations are same-origin only. A cross-site page must not be able
 * to log a visitor in as someone else (login CSRF) or log them out.
 */
import { Effect, Schema } from "effect";

import { readCappedBytes } from "../request-body";
import {
  clearAuthCookie,
  IdentityVerifier,
  serializeAuthCookie,
} from "./identity.server";

const ExchangeBody = Schema.Struct({ idToken: Schema.NonEmptyString });
const decodeJson = Schema.decodeUnknown(Schema.parseJson());
const decodeExchangeBody = Schema.decodeUnknown(ExchangeBody);

export const MAX_SESSION_BODY_BYTES = 16 * 1024;

const noContent = (setCookie: string) =>
  new Response(null, {
    headers: { "Cache-Control": "no-store", "Set-Cookie": setCookie },
    status: 204,
  });

const problem = (status: number, message: string) =>
  new Response(message, { headers: { "Cache-Control": "no-store" }, status });

/**
 * Same-origin check. `Sec-Fetch-Site` is authoritative where present;
 * otherwise the `Origin` header must match the request host. A request with
 * neither (old clients, some non-browser tools) is refused for mutations.
 */
export function isSameOrigin(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null) return fetchSite === "same-origin" || fetchSite === "none";
  const origin = request.headers.get("origin");
  if (origin === null) return false;
  return new URL(origin).host === new URL(request.url).host;
}

const isJson = (request: Request) =>
  (request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json");

export const handleSessionRequest = (
  request: Request,
): Effect.Effect<Response, never, IdentityVerifier> =>
  Effect.gen(function* () {
    if (request.method !== "POST" && request.method !== "DELETE") {
      return problem(405, "Method Not Allowed");
    }
    if (!isSameOrigin(request)) return problem(403, "Cross-site request refused");
    if (request.method === "DELETE") return noContent(clearAuthCookie());
    // JSON is a non-simple content type: cross-origin senders need a CORS
    // preflight we never answer. Second line of defence behind isSameOrigin.
    if (!isJson(request)) return problem(415, "Expected application/json");

    const bytes = yield* readCappedBytes(request, MAX_SESSION_BODY_BYTES).pipe(
      Effect.mapError((error) =>
        error.reason === "too-large"
          ? problem(413, "Payload Too Large")
          : problem(400, "Malformed JSON body"),
      ),
    );
    const raw = yield* decodeJson(new TextDecoder().decode(bytes)).pipe(
      Effect.mapError(() => problem(400, "Malformed JSON body")),
    );
    const body = yield* decodeExchangeBody(raw).pipe(
      Effect.mapError(() => problem(400, "Expected { idToken }")),
    );

    const verifier = yield* IdentityVerifier;
    const cookie = yield* verifier.createSession(body.idToken).pipe(
      Effect.mapError((error) =>
        error.reason === "unavailable"
          ? problem(503, "Identity service unavailable")
          : problem(401, "Invalid or expired ID token"),
      ),
    );
    return noContent(serializeAuthCookie(cookie));
  }).pipe(Effect.merge);
