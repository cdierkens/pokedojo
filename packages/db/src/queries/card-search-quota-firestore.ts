import type { Firestore } from "@google-cloud/firestore";
import type { CardSearchQuotaBucket, CardSearchQuotaStoreService } from "@pokedojo/logic";

import { Timestamp } from "@google-cloud/firestore";
import {
  canonicalizeCardSearchQuotaIp,
  CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR,
  CARD_SEARCH_QUOTA_RETENTION_MS,
  CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR,
  CardSearchQuotaExceededError,
  CardSearchQuotaStore,
  CardSearchQuotaStoreError,
  rateWindowKey,
  secondsUntilWindowEnd,
} from "@pokedojo/logic";
import { Effect, Layer } from "effect";
import { createHash } from "node:crypto";

import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";

const CARD_SEARCH_QUOTA = "cardSearchQuota";

export const hashCardSearchQuotaSubject = (
  bucket: CardSearchQuotaBucket,
  subject: string,
): string => {
  const canonicalSubject = bucket === "ip" ? canonicalizeCardSearchQuotaIp(subject) : subject;
  const digest = createHash("sha256").update(`${bucket}:${canonicalSubject}`).digest("hex");
  return `${bucket}_${digest}`;
};

interface BucketState {
  readonly count: number;
  readonly effectiveWindowKey: string;
  readonly expireAtMs: number;
}

type ConsumeOutcome =
  | "allowed"
  | {
      readonly bucket: CardSearchQuotaBucket;
      readonly effectiveWindowKey: string;
    };

type QuotaSnapshot = undefined | { exists: boolean; get: (fieldPath: string) => unknown };

const windowEndMs = (windowKey: string): number => {
  const year = Number(windowKey.slice(0, 4));
  const month = Number(windowKey.slice(4, 6));
  const day = Number(windowKey.slice(6, 8));
  const hour = Number(windowKey.slice(8, 10));
  return Date.UTC(year, month - 1, day, hour + 1);
};

const bucketStateFor = (snapshot: QuotaSnapshot, requestWindowKey: string, now: number): BucketState => {
  const storedWindowKeyValue = snapshot?.exists === true ? snapshot.get("windowKey") : undefined;
  const storedWindowKey = typeof storedWindowKeyValue === "string" ? storedWindowKeyValue : undefined;
  const effectiveWindowKey =
    storedWindowKey !== undefined && storedWindowKey > requestWindowKey
      ? storedWindowKey
      : requestWindowKey;
  const storedCountValue = snapshot?.exists === true ? snapshot.get("count") : undefined;
  const count =
    storedWindowKey === effectiveWindowKey && typeof storedCountValue === "number"
      ? storedCountValue
      : 0;
  const storedExpireAt = snapshot?.exists === true ? snapshot.get("expireAt") : undefined;
  const storedExpireAtMs = storedExpireAt instanceof Timestamp ? storedExpireAt.toMillis() : 0;
  return {
    count,
    effectiveWindowKey,
    expireAtMs: Math.max(now + CARD_SEARCH_QUOTA_RETENTION_MS, storedExpireAtMs),
  };
};

export function makeFirestoreCardSearchQuotaStore(db: Firestore): CardSearchQuotaStoreService {
  const collection = db.collection(CARD_SEARCH_QUOTA);

  return {
    consume: ({ ip, now, uid }) =>
      Effect.gen(function* () {
        const windowKey = rateWindowKey(now);
        const uidRef = uid === null ? null : collection.doc(hashCardSearchQuotaSubject("uid", uid));
        const ipRef = collection.doc(hashCardSearchQuotaSubject("ip", ip));
        const refs = uidRef === null ? [ipRef] : [uidRef, ipRef];

        const outcome = yield* Effect.tryPromise({
          catch: (cause) =>
            new CardSearchQuotaStoreError({
              cause,
              message: "card search quota consume failed",
            }),
          try: () =>
            db.runTransaction(
              async (tx): Promise<ConsumeOutcome> => {
                const snapshots = await tx.getAll(...refs);
                const uidState =
                  uidRef === null ? null : bucketStateFor(snapshots[0], windowKey, now);
                const ipState = bucketStateFor(
                  uidRef === null ? snapshots[0] : snapshots[1],
                  windowKey,
                  now,
                );
                if (uidState !== null && uidState.count >= CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR) {
                  return { bucket: "uid", effectiveWindowKey: uidState.effectiveWindowKey };
                }
                if (ipState.count >= CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR) {
                  return { bucket: "ip", effectiveWindowKey: ipState.effectiveWindowKey };
                }

                if (uidRef !== null && uidState !== null) {
                  tx.set(uidRef, {
                    count: uidState.count + 1,
                    expireAt: Timestamp.fromMillis(uidState.expireAtMs),
                    windowKey: uidState.effectiveWindowKey,
                  });
                }
                tx.set(ipRef, {
                  count: ipState.count + 1,
                  expireAt: Timestamp.fromMillis(ipState.expireAtMs),
                  windowKey: ipState.effectiveWindowKey,
                });
                return "allowed";
              },
              { maxAttempts: 10 },
            ),
        });

        if (outcome !== "allowed") {
          const retryAfterSeconds =
            outcome.effectiveWindowKey === windowKey
              ? secondsUntilWindowEnd(now)
              : Math.max(1, Math.ceil((windowEndMs(outcome.effectiveWindowKey) - now) / 1000));
          return yield* Effect.fail(
            new CardSearchQuotaExceededError({
              bucket: outcome.bucket,
              retryAfterSeconds,
            }),
          );
        }
      }),
  };
}

export const CardSearchQuotaStoreLayer = Layer.effect(
  CardSearchQuotaStore,
  Effect.map(FirestoreClient, ({ db }) => makeFirestoreCardSearchQuotaStore(db)),
);

export const CardSearchQuotaStoreLive = CardSearchQuotaStoreLayer.pipe(
  Layer.provide(FirestoreClientLive),
);
