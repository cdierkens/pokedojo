/**
 * Server-verified identity.
 *
 * The browser exchanges its Firebase ID token at `/auth/session`; the server
 * verifies it with the Admin SDK, mints a Firebase session cookie and stores
 * it httpOnly as `pokedojo-auth`. Loaders and actions call `getVerifiedUid`
 * (Option) or `requireVerifiedUid` (401) — the uid never comes from the
 * client unverified.
 *
 * An expired or otherwise invalid cookie is simply "no identity": the client
 * re-exchanges on its next `onIdTokenChanged` tick, so expiry never becomes
 * an error page. Anonymous Firebase users go through the same path.
 */
import { Context, Data, Effect, Layer, Option, Schema } from "effect";
import { getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

import { runLoader } from "../run-effect";

export const AUTH_COOKIE_NAME = "pokedojo-auth";

// Firebase caps session cookies at 14 days.
export const SESSION_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export interface IdentityVerifierService {
  /** Exchange a fresh ID token for a session cookie value. */
  readonly createSession: (idToken: string) => Effect.Effect<string, IdentityError>;
  /** Verify a session cookie value; `expired`/`invalid` are the non-identity outcomes. */
  readonly verifySession: (cookie: string) => Effect.Effect<VerifiedIdentity, IdentityError>;
}

export interface VerifiedIdentity {
  /** Verified email from the session claims, or null for anonymous/unverified. */
  readonly email: null | string;
  readonly isAnonymous: boolean;
  readonly uid: string;
}

export class IdentityError extends Data.TaggedError("IdentityError")<{
  readonly cause?: unknown;
  readonly message: string;
  readonly reason: "expired" | "invalid" | "unavailable";
}> {}

export class IdentityVerifier extends Context.Tag("IdentityVerifier")<
  IdentityVerifier,
  IdentityVerifierService
>() {}

/** Raised by `requireVerifiedUid` for requests with no verifiable identity. */
export class UnauthenticatedError extends Data.TaggedError("UnauthenticatedError")<{
  readonly message: string;
}> {
  constructor() {
    super({ message: "No verified identity on request" });
  }
}

// --- Admin SDK implementation -------------------------------------------

const FirebaseAuthErrorSchema = Schema.Struct({ code: Schema.String });
const isFirebaseAuthError = Schema.is(FirebaseAuthErrorSchema);

const EXPIRED_CODES = new Set([
  "auth/id-token-expired",
  "auth/id-token-revoked",
  "auth/session-cookie-expired",
  "auth/session-cookie-revoked",
]);

// Codes that mean "the credential itself is bad". Anything else under
// auth/* (internal-error, network, insufficient-permission…) is a backend
// problem and must not be mistaken for a rejected visitor.
const INVALID_CODES = new Set([
  "auth/argument-error",
  "auth/invalid-argument",
  "auth/invalid-id-token",
  "auth/invalid-session-cookie",
  "auth/user-disabled",
  "auth/user-not-found",
]);

const classify = (message: string) => (cause: unknown): IdentityError => {
  if (isFirebaseAuthError(cause)) {
    if (EXPIRED_CODES.has(cause.code)) return new IdentityError({ cause, message, reason: "expired" });
    if (INVALID_CODES.has(cause.code)) return new IdentityError({ cause, message, reason: "invalid" });
  }
  return new IdentityError({ cause, message, reason: "unavailable" });
};

function adminAuth() {
  const app =
    getApps().length > 0
      ? getApp()
      : initializeApp({ projectId: process.env.GOOGLE_CLOUD_PROJECT ?? "pokemon-496719" });
  return getAuth(app);
}

export const makeAdminIdentityVerifier = (): IdentityVerifierService => ({
  createSession: (idToken) =>
    Effect.tryPromise({
      catch: classify("createSessionCookie failed"),
      try: () => adminAuth().createSessionCookie(idToken, { expiresIn: SESSION_MAX_AGE_MS }),
    }),
  verifySession: (cookie) =>
    Effect.tryPromise({
      catch: classify("verifySessionCookie failed"),
      // Local signature/expiry check only — no per-request round-trip to
      // Firebase. Revocation is bounded by the 14-day cookie lifetime.
      try: () => adminAuth().verifySessionCookie(cookie, false),
    }).pipe(
      Effect.map((claims) => ({
        email: claims.email_verified ? (claims.email ?? null) : null,
        isAnonymous: claims.firebase.sign_in_provider === "anonymous",
        uid: claims.uid,
      })),
    ),
});

export const IdentityVerifierLive = Layer.sync(IdentityVerifier, makeAdminIdentityVerifier);

// --- Cookie helpers -----------------------------------------------------

export function readAuthCookie(request: Request): Option.Option<string> {
  const header = request.headers.get("cookie") ?? "";
  const match = new RegExp(`(?:^|;\\s*)${AUTH_COOKIE_NAME}=([^;]+)`).exec(header);
  return match?.[1] ? Option.some(match[1]) : Option.none();
}

const secureAttr = () => (process.env.NODE_ENV === "production" ? "; Secure" : "");

export function clearAuthCookie(): string {
  return `${AUTH_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly${secureAttr()}`;
}

export function serializeAuthCookie(value: string): string {
  const maxAge = Math.floor(SESSION_MAX_AGE_MS / 1000);
  return `${AUTH_COOKIE_NAME}=${value}; Path=/; Max-Age=${maxAge}; SameSite=Lax; HttpOnly${secureAttr()}`;
}

// --- Request helpers ----------------------------------------------------

/**
 * Verified identity for a request, or none. Absent, tampered, expired and
 * revoked cookies all yield none. A verifier that is `unavailable` fails:
 * that is the backend's problem, not the visitor's, and callers that would
 * otherwise serve a guest view must not mistake an outage for "no session".
 */
export const getVerifiedIdentityStrict = (
  request: Request,
): Effect.Effect<Option.Option<VerifiedIdentity>, IdentityError, IdentityVerifier> =>
  Effect.gen(function* () {
    const cookie = readAuthCookie(request);
    if (Option.isNone(cookie)) return Option.none();
    const verifier = yield* IdentityVerifier;
    return yield* verifier.verifySession(cookie.value).pipe(
      Effect.map(Option.some),
      Effect.catchTag("IdentityError", (error) =>
        error.reason === "unavailable" ? Effect.fail(error) : Effect.succeed(Option.none()),
      ),
    );
  });

/** As `getVerifiedIdentityStrict`, but an unavailable verifier is logged and treated as none. */
export const getVerifiedIdentity = (
  request: Request,
): Effect.Effect<Option.Option<VerifiedIdentity>, never, IdentityVerifier> =>
  getVerifiedIdentityStrict(request).pipe(
    Effect.catchTag("IdentityError", (error) =>
      Effect.as(Effect.logWarning(`identity: verifier unavailable: ${error.message}`), Option.none()),
    ),
  );

export const getVerifiedUidEffect = (
  request: Request,
): Effect.Effect<Option.Option<string>, never, IdentityVerifier> =>
  getVerifiedIdentity(request).pipe(Effect.map(Option.map((identity) => identity.uid)));

export const requireVerifiedUidEffect = (
  request: Request,
): Effect.Effect<string, UnauthenticatedError, IdentityVerifier> =>
  getVerifiedUidEffect(request).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(new UnauthenticatedError()),
        onSome: Effect.succeed,
      }),
    ),
  );

/** Loader/action helper: the verified uid, or `null` for an unauthenticated request. */
export function getVerifiedUid(request: Request): Promise<null | string> {
  return runLoader(
    getVerifiedUidEffect(request).pipe(
      Effect.map(Option.getOrNull),
      Effect.provide(IdentityVerifierLive),
    ),
    { spanName: "auth.getVerifiedUid" },
  );
}

/** Loader/action helper: the verified (email_verified) email, or `null`. */
export const getVerifiedEmailEffect = (
  request: Request,
): Effect.Effect<null | string, never, IdentityVerifier> =>
  getVerifiedIdentity(request).pipe(
    Effect.map(Option.flatMap((identity) => Option.fromNullable(identity.email))),
    Effect.map(Option.getOrNull),
  );

export function getVerifiedEmail(request: Request): Promise<null | string> {
  return runLoader(
    getVerifiedEmailEffect(request).pipe(Effect.provide(IdentityVerifierLive)),
    { spanName: "auth.getVerifiedEmail" },
  );
}

/** Loader/action helper: the verified uid, or a thrown 401 Response. */
export function requireVerifiedUid(request: Request): Promise<string> {
  return runLoader(
    requireVerifiedUidEffect(request).pipe(Effect.provide(IdentityVerifierLive)),
    { errorMap: { UnauthenticatedError: 401 }, spanName: "auth.requireVerifiedUid" },
  );
}
