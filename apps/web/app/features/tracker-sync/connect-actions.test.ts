// @vitest-environment node
import type { TrackerTokenCrypto } from "@pokedojo/logic";

import { makeInMemoryTrackerTokenStore, TrackerTokenStore, TrackerTokenStoreError } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import type { VerifiedIdentity } from "~/lib/auth/identity.server";

import {
  buildDestinationConfig,
  connectActionStatus,
  crossSiteRefused,
  storeUnavailable,
  trackerConnectAction,
  trackerConnectLoader,
} from "./connect-actions";

const CRYPTO: TrackerTokenCrypto = {
  generateToken: () => `pdj_${randomBytes(32).toString("base64url")}`,
  hashToken: (token) => createHash("sha256").update(token).digest("hex"),
};

const NOW = Date.UTC(2026, 9, 12, 14, 30);
const ALICE = Option.some({ email: "alice@example.com", isAnonymous: false, uid: "alice" });
const ANON = Option.some({ email: null, isAnonymous: true, uid: "anon-1" });

const formOf = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
};

const setup = async () => {
  const store = await Effect.runPromise(makeInMemoryTrackerTokenStore(CRYPTO));
  const provide = Effect.provide(Layer.succeed(TrackerTokenStore, store));
  const act = (fields: Record<string, string>, identity: Option.Option<VerifiedIdentity> = ALICE, origin = "https://pokedojo.pro") =>
    Effect.runPromise(trackerConnectAction({ form: formOf(fields), identity, now: NOW, origin }).pipe(provide));
  const load = (identity: Parameters<typeof trackerConnectLoader>[0]) =>
    Effect.runPromise(trackerConnectLoader(identity).pipe(provide));
  return { act, load, store };
};

describe("buildDestinationConfig", () => {
  it("builds the PTCGL Tracker destination config", () => {
    expect(buildDestinationConfig("https://pokedojo.pro", "pdj_x")).toEqual({
      auth: { token: "pdj_x", type: "bearer" },
      name: "PokeDojo",
      ptcglTrackerDestination: 1,
      url: "https://pokedojo.pro/api/battle-logs",
    });
  });
});

describe("trackerConnectLoader", () => {
  it("is signed out for no identity and for anonymous identities", async () => {
    const { load } = await setup();
    const signedOut = { devices: [], maxDevices: 10, signedIn: false };
    expect(await load(Option.none())).toEqual(signedOut);
    expect(await load(ANON)).toEqual(signedOut);
  });

  it("lists the signed-in user's devices without exposing anything else", async () => {
    const { load, store } = await setup();
    const { record } = await Effect.runPromise(store.mint({ label: "Gaming PC", now: NOW, uid: "alice" }));
    await Effect.runPromise(store.mint({ label: "Bob PC", now: NOW, uid: "bob" }));
    expect(await load(ALICE)).toEqual({
      devices: [{ createdAt: NOW, id: record.id, label: "Gaming PC", lastUsedAt: null }],
      maxDevices: 10,
      signedIn: true,
    });
  });
});

describe("trackerConnectAction", () => {
  it("mints with a trimmed label and returns the config once", async () => {
    const { act, store } = await setup();
    const result = await act({ intent: "mint", label: "  Gaming PC  " });
    expect(result).toEqual({
      config: {
        auth: { token: expect.stringMatching(/^pdj_[A-Za-z0-9_-]{43}$/u), type: "bearer" },
        name: "PokeDojo",
        ptcglTrackerDestination: 1,
        url: "https://pokedojo.pro/api/battle-logs",
      },
      httpsWarning: false,
      intent: "mint",
      label: "Gaming PC",
      ok: true,
      tokenId: expect.stringMatching(/^[0-9a-f]{64}$/u),
    });
    expect(await Effect.runPromise(store.listForUid("alice"))).toHaveLength(1);
  });

  it("warns when the origin is not https", async () => {
    const { act } = await setup();
    expect(await act({ intent: "mint", label: "Laptop" }, ALICE, "http://localhost:5173")).toMatchObject({
      config: { url: "http://localhost:5173/api/battle-logs" },
      httpsWarning: true,
    });
  });

  it.each(["", "   ", "x".repeat(41)])("rejects the label %j", async (label) => {
    const { act } = await setup();
    expect(await act({ intent: "mint", label })).toEqual({
      message: "Enter a device label of 1 to 40 characters.",
      ok: false,
      reason: "invalid",
    });
  });

  it("refuses the 11th device", async () => {
    const { act, store } = await setup();
    await Effect.runPromise(
      Effect.forEach(Array.from({ length: 10 }, (_, i) => i), (i) =>
        store.mint({ label: `Device ${i}`, now: NOW, uid: "alice" }),
      ),
    );
    expect(await act({ intent: "mint", label: "One more" })).toEqual({
      message: "You can connect up to 10 devices. Revoke one to add another.",
      ok: false,
      reason: "limit",
    });
  });

  it("revokes the user's own device", async () => {
    const { act, store } = await setup();
    const { record } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: "alice" }));
    expect(await act({ id: record.id, intent: "revoke" })).toEqual({ id: record.id, intent: "revoke", ok: true });
    expect(await Effect.runPromise(store.listForUid("alice"))).toEqual([]);
  });

  it("answers not-found for someone else's device", async () => {
    const { act, store } = await setup();
    const { record } = await Effect.runPromise(store.mint({ label: "Bob PC", now: NOW, uid: "bob" }));
    expect(await act({ id: record.id, intent: "revoke" })).toMatchObject({ ok: false, reason: "not-found" });
    expect(await Effect.runPromise(store.listForUid("bob"))).toHaveLength(1);
  });

  it("rejects a malformed revoke id and an unknown intent", async () => {
    const { act } = await setup();
    expect(await act({ id: "../x", intent: "revoke" })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await act({ intent: "rotate" })).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses anonymous and absent identities", async () => {
    const { act, store } = await setup();
    expect(await act({ intent: "mint", label: "PC" }, ANON)).toMatchObject({ ok: false, reason: "unauthenticated" });
    expect(await act({ intent: "mint", label: "PC" }, Option.none())).toMatchObject({ ok: false, reason: "unauthenticated" });
    expect(await Effect.runPromise(store.listForUid("anon-1"))).toEqual([]);
  });
});

describe("trackerConnectAction when the store is down", () => {
  const down = Effect.fail(new TrackerTokenStoreError({ message: "firestore down" }));
  const failingStore = Layer.succeed(TrackerTokenStore, {
    consumeRate: () => down,
    listForUid: () => down,
    mint: () => down,
    resolve: () => down,
    revoke: () => down,
  });
  const act = (fields: Record<string, string>) =>
    Effect.runPromise(
      trackerConnectAction({ form: formOf(fields), identity: ALICE, now: NOW, origin: "https://pokedojo.pro" }).pipe(
        Effect.provide(failingStore),
      ),
    );

  it.each<Record<string, string>>([
    { intent: "mint", label: "PC" },
    { id: "a".repeat(64), intent: "revoke" },
  ])("answers unavailable for %j", async (fields) => {
    const result = await act(fields);
    expect(result).toEqual(storeUnavailable);
    expect(connectActionStatus(result)).toBe(503);
  });
});

describe("connectActionStatus", () => {
  it.each([
    ["forbidden", 403],
    ["invalid", 400],
    ["limit", 409],
    ["not-found", 404],
    ["unauthenticated", 401],
    ["unavailable", 503],
  ] as const)("maps %s to %i", (reason, status) => {
    expect(connectActionStatus({ message: "x", ok: false, reason })).toBe(status);
  });

  it("maps success to 200 and the cross-site refusal to 403", () => {
    expect(connectActionStatus({ id: "x", intent: "revoke", ok: true })).toBe(200);
    expect(connectActionStatus(crossSiteRefused)).toBe(403);
  });
});
