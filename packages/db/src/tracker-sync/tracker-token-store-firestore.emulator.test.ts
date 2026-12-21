/**
 * Integration test: the Firestore TrackerTokenStore mints hash-keyed records,
 * enforces the per-uid cap and the hourly rate window transactionally, and
 * revoke deletes the windows subcollection with the token.
 *
 * Requires FIRESTORE_EMULATOR_HOST (see scripts/with-firebase-emulators.sh).
 * Run via `pnpm test:integration`.
 */
import { MAX_TRACKER_TOKENS_PER_UID, TRACKER_RATE_LIMIT_PER_HOUR } from "@pokedojo/logic";
import { Effect, Either } from "effect";
import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { getDb } from "../firestore.js";
import {
  generateTrackerToken,
  hashTrackerToken,
  makeFirestoreTrackerTokenStore,
} from "./tracker-token-store-firestore.js";

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const describeEmulator = hasEmulator ? describe : describe.skip;

const db = getDb();
const store = makeFirestoreTrackerTokenStore(db);
const suffix = randomUUID().slice(0, 8);
const uidFor = (name: string) => `${name}-${suffix}`;

const NOW = Date.UTC(2026, 9, 12, 14, 30);
const HOUR = 3_600_000;

describe("tracker token crypto", () => {
  it("generates pdj_ + 43 base64url characters, unique per call", () => {
    const first = generateTrackerToken();
    expect(first).toMatch(/^pdj_[A-Za-z0-9_-]{43}$/u);
    expect(generateTrackerToken()).not.toBe(first);
  });

  it("hashes with sha256 hex", () => {
    expect(hashTrackerToken("pdj_x")).toBe(createHash("sha256").update("pdj_x").digest("hex"));
    expect(hashTrackerToken("pdj_x")).toMatch(/^[0-9a-f]{64}$/u);
  });
});

describeEmulator("Firestore TrackerTokenStore (emulator)", () => {
  it("mints, resolves and touches lastUsedAt", async () => {
    const uid = uidFor("mint");
    const { record, token } = await Effect.runPromise(store.mint({ label: "Gaming PC", now: NOW, uid }));
    expect(record.id).toBe(hashTrackerToken(token));
    const raw = await db.collection("trackerTokens").doc(record.id).get();
    expect(raw.get("uid")).toBe(uid);
    expect(JSON.stringify(raw.data())).not.toContain(token);

    const resolved = await Effect.runPromise(store.resolve(token, NOW + 1000));
    expect(resolved.uid).toBe(uid);
    const listed = await Effect.runPromise(store.listForUid(uid));
    expect(listed.map((token) => token.lastUsedAt)).toEqual([NOW + 1000]);
  });

  it("refuses the 11th token for a uid", async () => {
    const uid = uidFor("cap");
    await Effect.runPromise(
      Effect.forEach(Array.from({ length: MAX_TRACKER_TOKENS_PER_UID }, (_, i) => i), (i) =>
        store.mint({ label: `Device ${i}`, now: NOW + i, uid }),
      ),
    );
    const eleventh = await Effect.runPromise(Effect.either(store.mint({ label: "One more", now: NOW, uid })));
    expect(eleventh).toMatchObject({ _tag: "Left", left: { _tag: "TokenLimitError", limit: 10 } });
    expect(await Effect.runPromise(store.listForUid(uid))).toHaveLength(10);
  }, 30_000);

  it("allows 120 posts per hour window, then fails until the next hour", async () => {
    const { record } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: uidFor("rate") }));
    await Effect.runPromise(Effect.repeatN(store.consumeRate(record.id, NOW), TRACKER_RATE_LIMIT_PER_HOUR - 1));
    const over = await Effect.runPromise(Effect.either(store.consumeRate(record.id, NOW)));
    expect(over).toMatchObject({ _tag: "Left", left: { _tag: "RateLimitedError", retryAfterSeconds: 1800 } });
    const window = await db.collection("trackerTokens").doc(record.id).collection("windows").doc("2026101214").get();
    expect(window.get("count")).toBe(120);
    expect(Either.isRight(await Effect.runPromise(Effect.either(store.consumeRate(record.id, NOW + HOUR))))).toBe(true);
  }, 30_000);

  it("revokes for the owner only and deletes the token's windows", async () => {
    const uid = uidFor("revoke");
    const { record, token } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid }));
    await Effect.runPromise(store.consumeRate(record.id, NOW));

    const stranger = await Effect.runPromise(Effect.either(store.revoke(uidFor("stranger"), record.id)));
    expect(stranger).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenNotFoundError" } });

    await Effect.runPromise(store.revoke(uid, record.id));
    const windows = await db.collection("trackerTokens").doc(record.id).collection("windows").get();
    expect(windows.size).toBe(0);
    const resolved = await Effect.runPromise(Effect.either(store.resolve(token, NOW)));
    expect(resolved).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenError", reason: "unknown" } });
  });

  it("consumeRate fails unknown after revoke and leaves no window document", async () => {
    const uid = uidFor("revoke-race");
    const { record } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid }));
    await Effect.runPromise(store.revoke(uid, record.id));
    const result = await Effect.runPromise(Effect.either(store.consumeRate(record.id, NOW)));
    expect(result).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenError", reason: "unknown" } });
    const windows = await db.collection("trackerTokens").doc(record.id).collection("windows").get();
    expect(windows.size).toBe(0);
  });

  it("reports malformed tokens and malformed ids without reading", async () => {
    const malformed = await Effect.runPromise(Effect.either(store.resolve("pdj_short", NOW)));
    expect(malformed).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenError", reason: "malformed" } });
    const badId = await Effect.runPromise(Effect.either(store.revoke(uidFor("x"), "../escape")));
    expect(badId).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenNotFoundError" } });
  });
});
