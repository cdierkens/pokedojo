import type { TrackerToken } from "@pokedojo/types";

import { TRACKER_TOKEN_SCOPE } from "@pokedojo/types";
import { Effect, Layer, Ref } from "effect";

import type { TrackerTokenStoreService } from "./tracker-token-store.js";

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
} from "./tracker-token-store.js";

/** Platform crypto, injected so `packages/logic` never imports `node:crypto`. */
export interface TrackerTokenCrypto {
  readonly generateToken: () => string;
  readonly hashToken: (token: string) => string;
}

/** Pure in-memory `TrackerTokenStore` for tests. Rate windows are keyed `${id}/${yyyymmddhh}`. */
export const makeInMemoryTrackerTokenStore = (crypto: TrackerTokenCrypto): Effect.Effect<TrackerTokenStoreService> =>
  Effect.gen(function* () {
    const recordsRef = yield* Ref.make(new Map<string, TrackerToken>());
    const windowsRef = yield* Ref.make(new Map<string, number>());

    const service: TrackerTokenStoreService = {
      consumeRate: (id, now) =>
        Effect.gen(function* () {
          const records = yield* Ref.get(recordsRef);
          if (!records.has(id)) return yield* Effect.fail(new TrackerTokenError({ reason: "unknown" }));
          const key = `${id}/${rateWindowKey(now)}`;
          const allowed = yield* Ref.modify(windowsRef, (windows): readonly [boolean, Map<string, number>] => {
            const count = windows.get(key) ?? 0;
            if (count >= TRACKER_RATE_LIMIT_PER_HOUR) return [false, windows];
            return [true, new Map(windows).set(key, count + 1)];
          });
          if (!allowed) {
            return yield* Effect.fail(new RateLimitedError({ retryAfterSeconds: secondsUntilWindowEnd(now) }));
          }
        }),

      listForUid: (uid) =>
        Ref.get(recordsRef).pipe(
          Effect.map((records) =>
            [...records.values()].filter((record) => record.uid === uid).sort((a, b) => a.createdAt - b.createdAt),
          ),
        ),

      mint: ({ label, now, uid }) =>
        Effect.gen(function* () {
          const token = crypto.generateToken();
          const record: TrackerToken = {
            createdAt: now,
            id: crypto.hashToken(token),
            label,
            lastUsedAt: null,
            scope: TRACKER_TOKEN_SCOPE,
            uid,
          };
          const created = yield* Ref.modify(recordsRef, (records): readonly [boolean, Map<string, TrackerToken>] => {
            const owned = [...records.values()].filter((existing) => existing.uid === uid).length;
            if (owned >= MAX_TRACKER_TOKENS_PER_UID) return [false, records];
            return [true, new Map(records).set(record.id, record)];
          });
          if (!created) return yield* Effect.fail(new TokenLimitError({ limit: MAX_TRACKER_TOKENS_PER_UID }));
          return { record, token };
        }),

      resolve: (token, now) =>
        Effect.gen(function* () {
          if (!isWellFormedTrackerToken(token)) return yield* Effect.fail(new TrackerTokenError({ reason: "malformed" }));
          const id = crypto.hashToken(token);
          const record = (yield* Ref.get(recordsRef)).get(id);
          if (record === undefined) return yield* Effect.fail(new TrackerTokenError({ reason: "unknown" }));
          if (shouldTouchLastUsed(record.lastUsedAt, now)) {
            yield* Ref.update(recordsRef, (records) => new Map(records).set(id, { ...record, lastUsedAt: now }));
          }
          return record;
        }),

      revoke: (uid, id) =>
        Effect.gen(function* () {
          const record = (yield* Ref.get(recordsRef)).get(id);
          if (record?.uid !== uid) {
            return yield* Effect.fail(new TrackerTokenNotFoundError({ id }));
          }
          yield* Ref.update(recordsRef, (records) => {
            const next = new Map(records);
            next.delete(id);
            return next;
          });
          yield* Ref.update(
            windowsRef,
            (windows) => new Map([...windows].filter(([key]) => !key.startsWith(`${id}/`))),
          );
        }),
    };

    return service;
  });

export const InMemoryTrackerTokenStoreLayer = (crypto: TrackerTokenCrypto) =>
  Layer.effect(TrackerTokenStore, makeInMemoryTrackerTokenStore(crypto));
