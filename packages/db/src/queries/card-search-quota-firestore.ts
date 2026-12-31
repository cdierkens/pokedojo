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

type ConsumeOutcome = "allowed" | "limited-ip" | "limited-uid";

const countForWindow = (snapshot: undefined | { exists: boolean; get: (fieldPath: string) => unknown }, windowKey: string): number => {
  if (snapshot?.exists !== true) return 0;
  const window = snapshot.get("windowKey");
  const count = snapshot.get("count");
  return window === windowKey && typeof count === "number" ? count : 0;
};

export function makeFirestoreCardSearchQuotaStore(db: Firestore): CardSearchQuotaStoreService {
  const collection = db.collection(CARD_SEARCH_QUOTA);

  return {
    consume: ({ ip, now, uid }) =>
      Effect.gen(function* () {
        const windowKey = rateWindowKey(now);
        const expireAt = Timestamp.fromMillis(now + CARD_SEARCH_QUOTA_RETENTION_MS);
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
                const uidCount = uidRef === null ? null : countForWindow(snapshots[0], windowKey);
                const ipCount = countForWindow(uidRef === null ? snapshots[0] : snapshots[1], windowKey);
                if (uidCount !== null && uidCount >= CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR) {
                  return "limited-uid";
                }
                if (ipCount >= CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR) return "limited-ip";

                if (uidRef !== null && uidCount !== null) {
                  tx.set(uidRef, { count: uidCount + 1, expireAt, windowKey });
                }
                tx.set(ipRef, { count: ipCount + 1, expireAt, windowKey });
                return "allowed";
              },
              { maxAttempts: 10 },
            ),
        });

        if (outcome === "limited-uid") {
          return yield* Effect.fail(
            new CardSearchQuotaExceededError({
              bucket: "uid",
              retryAfterSeconds: secondsUntilWindowEnd(now),
            }),
          );
        }
        if (outcome === "limited-ip") {
          return yield* Effect.fail(
            new CardSearchQuotaExceededError({
              bucket: "ip",
              retryAfterSeconds: secondsUntilWindowEnd(now),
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
