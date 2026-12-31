/* eslint-disable @typescript-eslint/consistent-type-assertions -- Minimal Firestore mock and timestamp readback in emulator tests */
/**
 * Firestore emulator tests for the shared Card Search quota store: hashed
 * documents, uid/IP hourly limits, retry values, pre-cookie behavior, reset,
 * concurrency, and failure mapping.
 */
import type { Firestore } from "@google-cloud/firestore";
import type { CardSearchQuotaBucket, CardSearchQuotaContext } from "@pokedojo/logic";

import { Timestamp } from "@google-cloud/firestore";
import {
  CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR,
  CARD_SEARCH_QUOTA_RETENTION_MS,
  CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR,
  rateWindowKey,
} from "@pokedojo/logic";
import { Effect } from "effect";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { getDb } from "../firestore.js";
import {
  hashCardSearchQuotaSubject,
  makeFirestoreCardSearchQuotaStore,
} from "./card-search-quota-firestore.js";

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const describeEmulator = hasEmulator ? describe : describe.skip;

const db = getDb();
const store = makeFirestoreCardSearchQuotaStore(db);
const col = db.collection("cardSearchQuota");
const suffix = randomUUID().slice(0, 8);

const NOW = Date.UTC(2026, 9, 12, 14, 30);
const uidFor = (name: string) => `${name}-uid-${suffix}`;
const ipFor = (name: string) => `198.51.100.${Math.floor(Math.random() * 200) + 1}-${name}-${suffix}`;

const docId = (bucket: CardSearchQuotaBucket, subject: string) =>
  hashCardSearchQuotaSubject(bucket, subject);

const seed = async (bucket: CardSearchQuotaBucket, subject: string, count: number, windowKey: string) => {
  await col.doc(docId(bucket, subject)).set({
    count,
    expireAt: Timestamp.fromMillis(NOW + CARD_SEARCH_QUOTA_RETENTION_MS),
    windowKey,
  });
};

describe("Card Search quota subject hashing", () => {
  it("hashes bucket and raw subject without storing raw values", () => {
    const hashed = hashCardSearchQuotaSubject("uid", "raw-uid");
    expect(hashed).toMatch(/^uid_[0-9a-f]{64}$/u);
    expect(hashed).not.toContain("raw-uid");
    expect(hashCardSearchQuotaSubject("ip", "203.0.113.9")).toMatch(/^ip_[0-9a-f]{64}$/u);
  });
});

describeEmulator("Firestore CardSearchQuotaStore (emulator)", () => {
  it("creates hashed uid and ip docs with count, windowKey, and 24h expireAt", async () => {
    const uid = uidFor("shape");
    const ip = ipFor("shape");
    await Effect.runPromise(store.consume({ ip, now: NOW, uid }));

    const uidDoc = col.doc(docId("uid", uid));
    const ipDoc = col.doc(docId("ip", ip));
    const uidSnap = await uidDoc.get();
    const ipSnap = await ipDoc.get();
    const snapshots = [[uidSnap, uid], [ipSnap, ip]] as const;

    for (const [snap, raw] of snapshots) {
      expect(snap.exists).toBe(true);
      expect(snap.id).not.toContain(raw);
      expect(JSON.stringify(snap.data())).not.toContain(raw);
      expect(snap.get("count")).toBe(1);
      expect(snap.get("windowKey")).toBe(rateWindowKey(NOW));
      const expireAt = snap.get("expireAt");
      expect(expireAt).toBeInstanceOf(Timestamp);
      if (expireAt instanceof Timestamp) expect(expireAt.toMillis()).toBe(NOW + CARD_SEARCH_QUOTA_RETENTION_MS);
    }
  });

  it("allows uid 60 and ip 1 then rejects the next uid request without incrementing", async () => {
    const uid = uidFor("uid-limit");
    const ip = ipFor("uid-limit");
    await seed("uid", uid, CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR - 1, rateWindowKey(NOW));

    await Effect.runPromise(store.consume({ ip, now: NOW, uid }));
    const uidAfterSuccess = await col.doc(docId("uid", uid)).get();
    const ipAfterSuccess = await col.doc(docId("ip", ip)).get();
    expect(uidAfterSuccess.get("count")).toBe(CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR);
    expect(ipAfterSuccess.get("count")).toBe(1);

    const blocked = await Effect.runPromise(Effect.either(store.consume({ ip, now: NOW, uid })));
    expect(blocked).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaExceededError", bucket: "uid", retryAfterSeconds: 1800 },
    });
    expect((await col.doc(docId("uid", uid)).get()).get("count")).toBe(60);
    expect((await col.doc(docId("ip", ip)).get()).get("count")).toBe(1);
  }, 30_000);

  it("uses only the ip bucket without a uid and stops at 600", async () => {
    const ip = ipFor("pre-cookie");
    await seed("ip", ip, CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR - 1, rateWindowKey(NOW));
    const before = (await col.get()).size;

    await Effect.runPromise(store.consume({ ip, now: NOW, uid: null }));
    expect((await col.doc(docId("ip", ip)).get()).get("count")).toBe(600);

    const blocked = await Effect.runPromise(
      Effect.either(store.consume({ ip, now: NOW, uid: null })),
    );
    expect(blocked).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaExceededError", bucket: "ip", retryAfterSeconds: 1800 },
    });
    expect((await col.doc(docId("ip", ip)).get()).get("count")).toBe(600);
    expect((await col.get()).size).toBe(before);
  }, 30_000);

  it("reports uid before ip when both buckets are limited and leaves counts unchanged", async () => {
    const uid = uidFor("both");
    const ip = ipFor("both");
    const windowKey = rateWindowKey(NOW);
    await seed("uid", uid, CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR, windowKey);
    await seed("ip", ip, CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR, windowKey);

    const blocked = await Effect.runPromise(Effect.either(store.consume({ ip, now: NOW, uid })));
    expect(blocked).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaExceededError", bucket: "uid", retryAfterSeconds: 1800 },
    });
    expect((await col.doc(docId("uid", uid)).get()).get("count")).toBe(60);
    expect((await col.doc(docId("ip", ip)).get()).get("count")).toBe(600);
  }, 30_000);

  it("reports the ip limit without incrementing uid when uid has room", async () => {
    const uid = uidFor("ip-only");
    const ip = ipFor("ip-only");
    const windowKey = rateWindowKey(NOW);
    await seed("uid", uid, 1, windowKey);
    await seed("ip", ip, CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR, windowKey);

    const blocked = await Effect.runPromise(Effect.either(store.consume({ ip, now: NOW, uid })));
    expect(blocked).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaExceededError", bucket: "ip", retryAfterSeconds: 1800 },
    });
    expect((await col.doc(docId("uid", uid)).get()).get("count")).toBe(1);
    expect((await col.doc(docId("ip", ip)).get()).get("count")).toBe(600);
  }, 30_000);

  it("resets the ip window in the next UTC hour for uid and pre-cookie requests", async () => {
    const uid = uidFor("ip-reset");
    const ipWithUid = ipFor("ip-reset-uid");
    const ipAnon = ipFor("ip-reset-anon");
    await seed("ip", ipWithUid, CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR, "2026101214");
    await seed("ip", ipAnon, CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR, "2026101214");

    const nextHour = Date.UTC(2026, 9, 12, 15, 0, 0);
    await Effect.runPromise(store.consume({ ip: ipWithUid, now: nextHour, uid }));
    const ipWithUidDoc = await col.doc(docId("ip", ipWithUid)).get();
    expect(ipWithUidDoc.get("count")).toBe(1);
    expect(ipWithUidDoc.get("windowKey")).toBe("2026101215");
    const uidDoc = await col.doc(docId("uid", uid)).get();
    expect(uidDoc.get("count")).toBe(1);
    expect(uidDoc.get("windowKey")).toBe("2026101215");

    await Effect.runPromise(store.consume({ ip: ipAnon, now: nextHour, uid: null }));
    const ipAnonDoc = await col.doc(docId("ip", ipAnon)).get();
    expect(ipAnonDoc.get("count")).toBe(1);
    expect(ipAnonDoc.get("windowKey")).toBe("2026101215");
  }, 30_000);

  it("resets the same document to count 1 in the next UTC hour", async () => {
    const uid = uidFor("reset");
    const ip = ipFor("reset");
    await seed("uid", uid, CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR, "2026101214");

    const nextHour = Date.UTC(2026, 9, 12, 15, 0, 0);
    await Effect.runPromise(store.consume({ ip, now: nextHour, uid }));
    const reset = await col.doc(docId("uid", uid)).get();
    expect(reset.get("count")).toBe(1);
    expect(reset.get("windowKey")).toBe("2026101215");

    await seed("uid", uid, 59, "2026101215");
    const halfPast = Date.UTC(2026, 9, 12, 15, 30, 0);
    await Effect.runPromise(store.consume({ ip, now: halfPast, uid }));
    expect((await col.doc(docId("uid", uid)).get()).get("count")).toBe(60);

    const blocked = await Effect.runPromise(Effect.either(store.consume({ ip, now: halfPast, uid })));
    expect(blocked).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaExceededError", bucket: "uid", retryAfterSeconds: 1800 },
    });
  }, 30_000);

  it("serializes concurrent consumes at the uid boundary without overrun", async () => {
    const uid = uidFor("race");
    const ip = ipFor("race");
    await seed("uid", uid, CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR - 1, rateWindowKey(NOW));
    const context: CardSearchQuotaContext = { ip, now: NOW, uid };

    const results = await Effect.runPromise(
      Effect.all(
        [Effect.either(store.consume(context)), Effect.either(store.consume(context))],
        { concurrency: 2 },
      ),
    );

    expect(results.filter((result) => result._tag === "Right")).toHaveLength(1);
    const limited = results.filter((result) => result._tag === "Left");
    expect(limited).toHaveLength(1);
    expect(limited[0]).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaExceededError", bucket: "uid" },
    });
    expect((await col.doc(docId("uid", uid)).get()).get("count")).toBe(60);
  }, 30_000);

  it("maps Firestore transaction failure to CardSearchQuotaStoreError", async () => {
    const failing = {
      collection: () => ({ doc: () => ({}) }),
      runTransaction: () => Promise.reject(new Error("boom")),
    } as unknown as Firestore;
    const failingStore = makeFirestoreCardSearchQuotaStore(failing);

    const result = await Effect.runPromise(
      Effect.either(failingStore.consume({ ip: "203.0.113.9", now: NOW, uid: "uid-1" })),
    );
    expect(result).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "CardSearchQuotaStoreError",
        message: "card search quota consume failed",
      },
    });
  });
});
