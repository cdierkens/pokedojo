import type { TrackerToken } from "@pokedojo/types";

import { MAX_TRACKER_TOKENS_PER_UID, TrackerTokenStore, type TrackerTokenStoreError } from "@pokedojo/logic";
import { TrackerTokenLabelSchema } from "@pokedojo/types";
import { Effect, Either, Option, Schema } from "effect";

import type { VerifiedIdentity } from "~/lib/auth/identity.server";

export const TRACKER_ENDPOINT_PATH = "/api/battle-logs";

const LABEL_MESSAGE = "Enter a device label of 1 to 40 characters.";
const LIMIT_MESSAGE = `You can connect up to ${MAX_TRACKER_TOKENS_PER_UID} devices. Revoke one to add another.`;

const MintIntentSchema = Schema.Struct({
  intent: Schema.Literal("mint"),
  label: TrackerTokenLabelSchema,
});

const RevokeIntentSchema = Schema.Struct({
  id: Schema.String.pipe(Schema.pattern(/^[0-9a-f]{64}$/u)),
  intent: Schema.Literal("revoke"),
});

export const TrackerConnectIntentSchema = Schema.Union(MintIntentSchema, RevokeIntentSchema);

/** The JSON a user pastes into PTCGL Tracker's "Add destination". */
export interface TrackerDestinationConfig {
  readonly auth: { readonly token: string; readonly type: "bearer" };
  readonly name: "PokeDojo";
  readonly ptcglTrackerDestination: 1;
  readonly url: string;
}

export const buildDestinationConfig = (origin: string, token: string): TrackerDestinationConfig => ({
  auth: { token, type: "bearer" },
  name: "PokeDojo",
  ptcglTrackerDestination: 1,
  url: `${origin}${TRACKER_ENDPOINT_PATH}`,
});

export type ConnectActionData = ConnectActionFailure | MintSucceeded | RevokeSucceeded;

export interface ConnectActionFailure {
  readonly message: string;
  readonly ok: false;
  readonly reason: "forbidden" | "invalid" | "limit" | "not-found" | "unauthenticated" | "unavailable";
}

export interface MintSucceeded {
  readonly config: TrackerDestinationConfig;
  readonly httpsWarning: boolean;
  readonly intent: "mint";
  readonly label: string;
  readonly ok: true;
  readonly tokenId: string;
}

export interface RevokeSucceeded {
  readonly id: string;
  readonly intent: "revoke";
  readonly ok: true;
}

export interface TrackerConnectLoaderData {
  readonly devices: readonly TrackerDeviceRow[];
  readonly maxDevices: number;
  readonly signedIn: boolean;
}

export interface TrackerDeviceRow {
  readonly createdAt: number;
  readonly id: string;
  readonly label: string;
  readonly lastUsedAt: null | number;
}

const failure = (reason: ConnectActionFailure["reason"], message: string): ConnectActionFailure => ({
  message,
  ok: false,
  reason,
});

export const crossSiteRefused = failure("forbidden", "Cross-site request refused.");

export const storeUnavailable = failure("unavailable", "PokeDojo couldn't reach its database. Try again in a moment.");

/** Logs the outage and answers `storeUnavailable` so the page renders it inline. */
export const recoverUnavailable = (error: { readonly _tag: string; readonly message: string }) =>
  Effect.as(Effect.logError(`tracker connect: ${error._tag}: ${error.message}`), storeUnavailable);

const FAILURE_STATUS: Record<ConnectActionFailure["reason"], number> = {
  forbidden: 403,
  invalid: 400,
  limit: 409,
  "not-found": 404,
  unauthenticated: 401,
  unavailable: 503,
};

export const connectActionStatus = (result: ConnectActionData): number =>
  result.ok ? 200 : FAILURE_STATUS[result.reason];

/** Tokens belong to real accounts only; anonymous sessions can't connect a device. */
const signedInUid = (identity: Option.Option<VerifiedIdentity>): Option.Option<string> =>
  identity.pipe(
    Option.filter((verified) => !verified.isAnonymous),
    Option.map((verified) => verified.uid),
  );

const toRow = ({ createdAt, id, label, lastUsedAt }: TrackerToken): TrackerDeviceRow => ({
  createdAt,
  id,
  label,
  lastUsedAt,
});

export const trackerConnectLoader = (
  identity: Option.Option<VerifiedIdentity>,
): Effect.Effect<TrackerConnectLoaderData, TrackerTokenStoreError, TrackerTokenStore> =>
  Effect.gen(function* () {
    const uid = signedInUid(identity);
    if (Option.isNone(uid)) return { devices: [], maxDevices: MAX_TRACKER_TOKENS_PER_UID, signedIn: false };
    const store = yield* TrackerTokenStore;
    const tokens = yield* store.listForUid(uid.value);
    return { devices: tokens.map(toRow), maxDevices: MAX_TRACKER_TOKENS_PER_UID, signedIn: true };
  });

export interface TrackerConnectActionArgs {
  readonly form: FormData;
  readonly identity: Option.Option<VerifiedIdentity>;
  readonly now: number;
  /** `new URL(request.url).origin`; the config URL is built from it. */
  readonly origin: string;
}

export const trackerConnectAction = ({
  form,
  identity,
  now,
  origin,
}: TrackerConnectActionArgs): Effect.Effect<ConnectActionData, never, TrackerTokenStore> =>
  Effect.gen(function* () {
    const uid = signedInUid(identity);
    if (Option.isNone(uid)) return failure("unauthenticated", "Sign in to connect PTCGL Tracker.");

    const input = yield* Effect.either(Schema.decodeUnknown(TrackerConnectIntentSchema)(Object.fromEntries(form.entries())));
    if (Either.isLeft(input)) {
      return failure("invalid", form.get("intent") === "mint" ? LABEL_MESSAGE : "That request was malformed.");
    }

    const store = yield* TrackerTokenStore;
    if (input.right.intent === "mint") {
      return yield* store.mint({ label: input.right.label, now, uid: uid.value }).pipe(
        Effect.map(
          ({ record, token }): ConnectActionData => ({
            config: buildDestinationConfig(origin, token),
            httpsWarning: !origin.startsWith("https://"),
            intent: "mint",
            label: record.label,
            ok: true,
            tokenId: record.id,
          }),
        ),
        Effect.catchTags({
          TokenLimitError: () => Effect.succeed(failure("limit", LIMIT_MESSAGE)),
          TrackerTokenStoreError: recoverUnavailable,
        }),
      );
    }

    const { id } = input.right;
    return yield* store.revoke(uid.value, id).pipe(
      Effect.as<ConnectActionData>({ id, intent: "revoke", ok: true }),
      Effect.catchTags({
        TrackerTokenNotFoundError: () => Effect.succeed(failure("not-found", "That device is no longer connected.")),
        TrackerTokenStoreError: recoverUnavailable,
      }),
    );
  });
