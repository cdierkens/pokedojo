import { Effect, Either } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { TrackerTokenCrypto } from "./in-memory-tracker-token-store.js";

import { makeInMemoryTrackerTokenStore } from "./in-memory-tracker-token-store.js";
import { MAX_TRACKER_TOKENS_PER_UID, TRACKER_RATE_LIMIT_PER_HOUR } from "./tracker-token-store.js";

const NOW = Date.UTC(2026, 9, 12, 14, 30);
const MINUTE = 60_000;

const fakeCrypto = (): TrackerTokenCrypto => {
  let counter = 0;
  return {
    generateToken: () => {
      counter += 1;
      return `pdj_${String(counter).padStart(43, "a")}`;
    },
    hashToken: vi.fn((token: string) => `hash-${token}`),
  };
};

const setup = async () => {
  const crypto = fakeCrypto();
  const store = await Effect.runPromise(makeInMemoryTrackerTokenStore(crypto));
  return { crypto, store };
};

describe("InMemoryTrackerTokenStore", () => {
  it("mints a well-formed token and stores only its hash record", async () => {
    const { store } = await setup();
    const { record, token } = await Effect.runPromise(store.mint({ label: "Gaming PC", now: NOW, uid: "alice" }));
    expect(token).toMatch(/^pdj_[A-Za-z0-9_-]{43}$/u);
    expect(record).toEqual({
      createdAt: NOW,
      id: `hash-${token}`,
      label: "Gaming PC",
      lastUsedAt: null,
      scope: "battle-logs:write",
      uid: "alice",
    });
  });

  it("refuses the 11th token for a uid without affecting other uids", async () => {
    const { store } = await setup();
    await Effect.runPromise(
      Effect.forEach(Array.from({ length: MAX_TRACKER_TOKENS_PER_UID }, (_, i) => i), (i) =>
        store.mint({ label: `Device ${i}`, now: NOW + i, uid: "alice" }),
      ),
    );
    const eleventh = await Effect.runPromise(Effect.either(store.mint({ label: "One more", now: NOW, uid: "alice" })));
    expect(eleventh).toMatchObject({ _tag: "Left", left: { _tag: "TokenLimitError", limit: 10 } });
    const other = await Effect.runPromise(Effect.either(store.mint({ label: "Bob PC", now: NOW, uid: "bob" })));
    expect(Either.isRight(other)).toBe(true);
  });

  it("lists only the uid's own tokens, oldest first", async () => {
    const { store } = await setup();
    await Effect.runPromise(store.mint({ label: "Laptop", now: NOW + 5, uid: "alice" }));
    await Effect.runPromise(store.mint({ label: "Bob PC", now: NOW, uid: "bob" }));
    await Effect.runPromise(store.mint({ label: "Desktop", now: NOW, uid: "alice" }));
    const listed = await Effect.runPromise(store.listForUid("alice"));
    expect(listed.map((token) => token.label)).toEqual(["Desktop", "Laptop"]);
  });

  it("revokes only for the owner; anyone else gets not-found", async () => {
    const { store } = await setup();
    const { record, token } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: "alice" }));
    const stranger = await Effect.runPromise(Effect.either(store.revoke("bob", record.id)));
    expect(stranger).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenNotFoundError", id: record.id } });
    await Effect.runPromise(store.revoke("alice", record.id));
    const resolved = await Effect.runPromise(Effect.either(store.resolve(token, NOW)));
    expect(resolved).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenError", reason: "unknown" } });
    expect(await Effect.runPromise(store.listForUid("alice"))).toEqual([]);
  });

  it("rejects a malformed token without hashing or reading it", async () => {
    const { crypto, store } = await setup();
    const resolved = await Effect.runPromise(Effect.either(store.resolve("pdj_short", NOW)));
    expect(resolved).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenError", reason: "malformed" } });
    expect(crypto.hashToken).not.toHaveBeenCalled();
  });

  it("reports an unknown well-formed token", async () => {
    const { store } = await setup();
    const resolved = await Effect.runPromise(Effect.either(store.resolve(`pdj_${"z".repeat(43)}`, NOW)));
    expect(resolved).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenError", reason: "unknown" } });
  });

  it("touches lastUsedAt on first use and then at most hourly", async () => {
    const { store } = await setup();
    const { token } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: "alice" }));
    const lastUsed = async () => (await Effect.runPromise(store.listForUid("alice")))[0]?.lastUsedAt;

    await Effect.runPromise(store.resolve(token, NOW));
    expect(await lastUsed()).toBe(NOW);
    await Effect.runPromise(store.resolve(token, NOW + 30 * MINUTE));
    expect(await lastUsed()).toBe(NOW);
    await Effect.runPromise(store.resolve(token, NOW + 61 * MINUTE));
    expect(await lastUsed()).toBe(NOW + 61 * MINUTE);
  });

  it("allows 120 posts per hour window, then fails with the seconds left in the window", async () => {
    const { store } = await setup();
    const { record } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: "alice" }));
    await Effect.runPromise(Effect.repeatN(store.consumeRate(record.id, NOW), TRACKER_RATE_LIMIT_PER_HOUR - 1));
    const over = await Effect.runPromise(Effect.either(store.consumeRate(record.id, NOW)));
    expect(over).toMatchObject({ _tag: "Left", left: { _tag: "RateLimitedError", retryAfterSeconds: 1800 } });
    const nextHour = await Effect.runPromise(Effect.either(store.consumeRate(record.id, NOW + 30 * MINUTE)));
    expect(Either.isRight(nextHour)).toBe(true);
  });

  it("fails unknown after revoke instead of creating a rate window", async () => {
    const { store } = await setup();
    const { record } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: "alice" }));
    await Effect.runPromise(Effect.repeatN(store.consumeRate(record.id, NOW), TRACKER_RATE_LIMIT_PER_HOUR - 1));
    await Effect.runPromise(store.revoke("alice", record.id));
    const afterRevoke = await Effect.runPromise(Effect.either(store.consumeRate(record.id, NOW)));
    expect(afterRevoke).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenError", reason: "unknown" } });
  });
});
