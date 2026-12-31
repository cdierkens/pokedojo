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

const seed = async (
  bucket: CardSearchQuotaBucket,
  subject: string,
  count: number,
  windowKey: string,
  expireAtMs = NOW + CARD_SEARCH_QUOTA_RETENTION_MS,
) => {
  await col.doc(docId(bucket, subject)).set({
    count,
    expireAt: Timestamp.fromMillis(expireAtMs),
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

  it("canonicalizes IPv6 /64 subjects and preserves uid/IPv4 hashing", () => {
    expect(hashCardSearchQuotaSubject("uid", "raw-uid")).toBe(
      "uid_8f8c3e3578e2f3c62dbf3938812bb5ee16683941918bf3b267edecb9de1ed52e",
    );
    expect(hashCardSearchQuotaSubject("ip", "203.0.113.9")).toBe(
      "ip_c22db0284eb367261a5817173dc93d13d025906eea0d5268877045392e124049",
    );
    expect(hashCardSearchQuotaSubject("uid", "::ffff:203.0.113.9")).toBe(
      "uid_836a18f7457edf65b890dc86e1f8fcaa4eaba14c685ca1e33706c9c8f7fffe1d",
    );

    const same64 = [
      hashCardSearchQuotaSubject("ip", "2001:db8:1:2::1"),
      hashCardSearchQuotaSubject("ip", "2001:db8:1:2::9999"),
      hashCardSearchQuotaSubject("ip", "2001:DB8:0001:0002::1"),
      hashCardSearchQuotaSubject("ip", "2001:db8:1:2::203.0.113.9"),
    ];
    expect(new Set(same64).size).toBe(1);
    expect(hashCardSearchQuotaSubject("ip", "2001:db8:1:3::1")).not.toBe(same64[0]);

    const mapped = hashCardSearchQuotaSubject("ip", "203.0.113.9");
    expect(hashCardSearchQuotaSubject("ip", "::ffff:203.0.113.9")).toBe(mapped);
    expect(hashCardSearchQuotaSubject("ip", "::ffff:cb00:7109")).toBe(mapped);
    expect(hashCardSearchQuotaSubject("ip", "203.0.113.10")).not.toBe(mapped);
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

  it("reports uid before ip when both buckets are limited and leaves docs unchanged", async () => {
    const uid = uidFor("both");
    const ip = ipFor("both");
    const windowKey = rateWindowKey(NOW);
    const seededExpireAt = NOW + CARD_SEARCH_QUOTA_RETENTION_MS - 60_000;
    await seed("uid", uid, CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR, windowKey, seededExpireAt);
    await seed("ip", ip, CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR, windowKey, seededExpireAt);

    const blocked = await Effect.runPromise(Effect.either(store.consume({ ip, now: NOW, uid })));
    expect(blocked).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaExceededError", bucket: "uid", retryAfterSeconds: 1800 },
    });
    const uidDoc = await col.doc(docId("uid", uid)).get();
    const ipDoc = await col.doc(docId("ip", ip)).get();
    expect(uidDoc.get("count")).toBe(60);
    expect(ipDoc.get("count")).toBe(600);
    expect(uidDoc.get("windowKey")).toBe(windowKey);
    expect(ipDoc.get("windowKey")).toBe(windowKey);
    expect(uidDoc.get("expireAt").toMillis()).toBe(seededExpireAt);
    expect(ipDoc.get("expireAt").toMillis()).toBe(seededExpireAt);
  }, 30_000);

  it("reports the ip limit without changing uid or either doc when uid has room", async () => {
    const uid = uidFor("ip-only");
    const ip = ipFor("ip-only");
    const windowKey = rateWindowKey(NOW);
    const seededExpireAt = NOW + CARD_SEARCH_QUOTA_RETENTION_MS - 60_000;
    await seed("uid", uid, 1, windowKey, seededExpireAt);
    await seed("ip", ip, CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR, windowKey, seededExpireAt);

    const blocked = await Effect.runPromise(Effect.either(store.consume({ ip, now: NOW, uid })));
    expect(blocked).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaExceededError", bucket: "ip", retryAfterSeconds: 1800 },
    });
    const uidDoc = await col.doc(docId("uid", uid)).get();
    const ipDoc = await col.doc(docId("ip", ip)).get();
    expect(uidDoc.get("count")).toBe(1);
    expect(ipDoc.get("count")).toBe(600);
    expect(uidDoc.get("windowKey")).toBe(windowKey);
    expect(ipDoc.get("windowKey")).toBe(windowKey);
    expect(uidDoc.get("expireAt").toMillis()).toBe(seededExpireAt);
    expect(ipDoc.get("expireAt").toMillis()).toBe(seededExpireAt);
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

  it("shares one ip bucket and limit across IPv6 addresses in one /64", async () => {
    const ipA = "2001:db8:10:20::1";
    const ipB = "2001:db8:10:20::abcd";
    await seed("ip", ipA, CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR - 1, rateWindowKey(NOW));

    await Effect.runPromise(store.consume({ ip: ipA, now: NOW, uid: null }));
    expect((await col.doc(docId("ip", ipA)).get()).get("count")).toBe(600);

    const blocked = await Effect.runPromise(
      Effect.either(store.consume({ ip: ipB, now: NOW, uid: null })),
    );
    expect(blocked).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaExceededError", bucket: "ip", retryAfterSeconds: 1800 },
    });
    expect((await col.doc(docId("ip", ipA)).get()).get("count")).toBe(600);
  }, 30_000);

  it("folds IPv4-mapped IPv6 into the IPv4 bucket and keeps IPv4 addresses separate", async () => {
    const ipv4 = "198.51.100.42";
    const mapped = "::ffff:198.51.100.42";
    const separate = "198.51.100.43";
    const windowKey = rateWindowKey(NOW);
    await seed("ip", ipv4, 0, windowKey);
    await seed("ip", separate, 0, windowKey);

    await Effect.runPromise(store.consume({ ip: ipv4, now: NOW, uid: null }));
    await Effect.runPromise(store.consume({ ip: mapped, now: NOW, uid: null }));
    await Effect.runPromise(store.consume({ ip: separate, now: NOW, uid: null }));

    const shared = await col.doc(docId("ip", ipv4)).get();
    expect(shared.get("count")).toBe(2);
    expect(hashCardSearchQuotaSubject("ip", mapped)).toBe(docId("ip", ipv4));
    expect((await col.doc(docId("ip", separate)).get()).get("count")).toBe(1);
    expect(docId("ip", separate)).not.toBe(docId("ip", ipv4));
  }, 30_000);

  it("charges a stale request against the newer stored window without lowering it", async () => {
    const uid = uidFor("stale-allowed");
    const ip = ipFor("stale-allowed");
    const nextHour = Date.UTC(2026, 9, 12, 15, 0, 0);
    const newerExpireAt = nextHour + CARD_SEARCH_QUOTA_RETENTION_MS;

    await seed("uid", uid, CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR, "2026101214");
    await seed("ip", ip, CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR, "2026101214");

    await Effect.runPromise(store.consume({ ip, now: nextHour, uid }));
    await Effect.runPromise(store.consume({ ip, now: NOW, uid }));

    const uidDoc = await col.doc(docId("uid", uid)).get();
    const ipDoc = await col.doc(docId("ip", ip)).get();
    for (const snapshot of [uidDoc, ipDoc]) {
      expect(snapshot.get("count")).toBe(2);
      expect(snapshot.get("windowKey")).toBe("2026101215");
      expect(snapshot.get("expireAt").toMillis()).toBe(newerExpireAt);
    }

    await Effect.runPromise(store.consume({ ip, now: nextHour, uid }));
    expect((await col.doc(docId("uid", uid)).get()).get("count")).toBe(3);
    expect((await col.doc(docId("ip", ip)).get()).get("count")).toBe(3);
  }, 30_000);

  it("denies a stale request against a limited newer window using newer-hour retry without writing", async () => {
    const uid = uidFor("stale-limited");
    const ip = ipFor("stale-limited");
    const newerWindow = "2026101215";
    const seededExpireAt = Date.UTC(2026, 9, 12, 15, 0, 0) + CARD_SEARCH_QUOTA_RETENTION_MS;

    await seed("uid", uid, CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR, newerWindow, seededExpireAt);
    await seed("ip", ip, 1, newerWindow, seededExpireAt);

    const blocked = await Effect.runPromise(Effect.either(store.consume({ ip, now: NOW, uid })));
    expect(blocked).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaExceededError", bucket: "uid", retryAfterSeconds: 5400 },
    });

    const uidDoc = await col.doc(docId("uid", uid)).get();
    const ipDoc = await col.doc(docId("ip", ip)).get();
    expect(uidDoc.get("count")).toBe(60);
    expect(ipDoc.get("count")).toBe(1);
    expect(uidDoc.get("windowKey")).toBe(newerWindow);
    expect(ipDoc.get("windowKey")).toBe(newerWindow);
    expect(uidDoc.get("expireAt").toMillis()).toBe(seededExpireAt);
    expect(ipDoc.get("expireAt").toMillis()).toBe(seededExpireAt);
  }, 30_000);
});
