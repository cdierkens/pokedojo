/**
 * Server-side `TrackerTokenStore` backed by the admin Firestore client.
 *
 * Records live at `trackerTokens/{sha256(token) hex}`; the plaintext token is
 * never stored. Hourly rate windows live at
 * `trackerTokens/{id}/windows/{yyyymmddhh}` as `{ count }`.
 */
import type { Firestore } from "@google-cloud/firestore";
import type { TrackerTokenStoreService } from "@pokedojo/logic";
import type { TrackerToken } from "@pokedojo/types";

import {
  isWellFormedTrackerToken,
  MAX_TRACKER_TOKENS_PER_UID,
  RateLimitedError,
  rateWindowKey,
  secondsUntilWindowEnd,
  shouldTouchLastUsed,
  TokenLimitError,
  TRACKER_RATE_LIMIT_PER_HOUR,
  TrackerTokenError,
  TrackerTokenNotFoundError,
  TrackerTokenStore,
  TrackerTokenStoreError,
} from "@pokedojo/logic";
import { TRACKER_TOKEN_SCOPE, TrackerTokenSchema } from "@pokedojo/types";
import { Effect, Layer, Option } from "effect";
import { createHash, randomBytes } from "node:crypto";

import { decodeFirestoreDocOrFail, decodeFirestoreDocs } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";

const TRACKER_TOKENS = "trackerTokens";
const WINDOWS = "windows";
const TOKEN_ID = /^[0-9a-f]{64}$/u;

const decodeTokenOrFail = decodeFirestoreDocOrFail(TrackerTokenSchema);
const decodeTokens = decodeFirestoreDocs(TrackerTokenSchema);

/** `pdj_` + 32 random bytes as base64url (43 chars, no padding). */
export const generateTrackerToken = (): string => `pdj_${randomBytes(32).toString("base64url")}`;

export const hashTrackerToken = (token: string): string => createHash("sha256").update(token).digest("hex");

const fail = (message: string, cause?: unknown) => new TrackerTokenStoreError({ cause, message });

const wrap = <A>(run: () => Promise<A>, message: string) =>
  Effect.tryPromise({ catch: (cause) => fail(message, cause), try: run });

export function makeFirestoreTrackerTokenStore(db: Firestore): TrackerTokenStoreService {
  const col = db.collection(TRACKER_TOKENS);
  const span = (op: string) => Effect.withSpan(`db.trackerToken.${op}`);

  const getRecord = (id: string, operation: string): Effect.Effect<Option.Option<TrackerToken>, TrackerTokenStoreError> =>
    Effect.gen(function* () {
      const snap = yield* wrap(() => col.doc(id).get(), `${operation} failed`);
      if (!snap.exists) return Option.none<TrackerToken>();
      const record = yield* decodeTokenOrFail({
        collection: TRACKER_TOKENS,
        docId: snap.id,
        operation,
        raw: snap.data(),
      }).pipe(Effect.mapError((cause) => fail(cause.toString(), cause)));
      return Option.some(record);
    });

  return {
    consumeRate: (id, now) =>
      Effect.gen(function* () {
        const tokenRef = col.doc(id);
        const window = tokenRef.collection(WINDOWS).doc(rateWindowKey(now));
        const outcome = yield* wrap(
          () =>
            db.runTransaction(async (tx): Promise<"allowed" | "limited" | "unknown"> => {
              const [tokenSnapshot, snapshot] = await tx.getAll(tokenRef, window);
              if (tokenSnapshot?.exists !== true) return "unknown";
              const current: unknown = snapshot.get("count");
              const count = typeof current === "number" ? current : 0;
              if (count >= TRACKER_RATE_LIMIT_PER_HOUR) return "limited";
              tx.set(window, { count: count + 1 });
              return "allowed";
            }),
          "consumeRate failed",
        );
        if (outcome === "unknown") {
          return yield* Effect.fail(new TrackerTokenError({ reason: "unknown" }));
        }
        if (outcome === "limited") {
          return yield* Effect.fail(new RateLimitedError({ retryAfterSeconds: secondsUntilWindowEnd(now) }));
        }
      }).pipe(span("consumeRate")),

    listForUid: (uid) =>
      Effect.gen(function* () {
        const snap = yield* wrap(() => col.where("uid", "==", uid).get(), "listForUid failed");
        const tokens = yield* decodeTokens({
          collection: TRACKER_TOKENS,
          docs: snap.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
          operation: "listForUid",
        });
        return [...tokens].sort((a, b) => a.createdAt - b.createdAt);
      }).pipe(span("listForUid")),

    mint: ({ label, now, uid }) =>
      Effect.gen(function* () {
        const token = generateTrackerToken();
        const record: TrackerToken = {
          createdAt: now,
          id: hashTrackerToken(token),
          label,
          lastUsedAt: null,
          scope: TRACKER_TOKEN_SCOPE,
          uid,
        };
        const created = yield* wrap(
          () =>
            db.runTransaction(async (tx) => {
              const existing = await tx.get(col.where("uid", "==", uid));
              if (existing.size >= MAX_TRACKER_TOKENS_PER_UID) return false;
              tx.create(col.doc(record.id), record);
              return true;
            }),
          "mint failed",
        );
        if (!created) return yield* Effect.fail(new TokenLimitError({ limit: MAX_TRACKER_TOKENS_PER_UID }));
        return { record, token };
      }).pipe(span("mint")),

    resolve: (token, now) =>
      Effect.gen(function* () {
        if (!isWellFormedTrackerToken(token)) return yield* Effect.fail(new TrackerTokenError({ reason: "malformed" }));
        const record = yield* getRecord(hashTrackerToken(token), "resolve");
        if (Option.isNone(record)) return yield* Effect.fail(new TrackerTokenError({ reason: "unknown" }));
        if (shouldTouchLastUsed(record.value.lastUsedAt, now)) {
          yield* wrap(() => col.doc(record.value.id).update({ lastUsedAt: now }), "resolve: lastUsedAt touch failed").pipe(
            Effect.catchTag("TrackerTokenStoreError", (error) => Effect.logWarning(`tracker-token: ${error.message}`)),
          );
        }
        return record.value;
      }).pipe(span("resolve")),

    revoke: (uid, id) =>
      Effect.gen(function* () {
        if (!TOKEN_ID.test(id)) return yield* Effect.fail(new TrackerTokenNotFoundError({ id }));
        const record = yield* getRecord(id, "revoke");
        if (Option.isNone(record) || record.value.uid !== uid) {
          return yield* Effect.fail(new TrackerTokenNotFoundError({ id }));
        }
        yield* wrap(() => db.recursiveDelete(col.doc(id)), "revoke failed");
      }).pipe(span("revoke")),
  };
}

export const TrackerTokenStoreLayer = Layer.effect(
  TrackerTokenStore,
  Effect.map(FirestoreClient, ({ db }) => makeFirestoreTrackerTokenStore(db)),
);

export const TrackerTokenStoreLive = TrackerTokenStoreLayer.pipe(Layer.provide(FirestoreClientLive));
