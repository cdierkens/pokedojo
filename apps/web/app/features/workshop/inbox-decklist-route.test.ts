// @vitest-environment node
import type { SyncedLog } from "@pokedojo/types";

import {
  InMemorySyncedLogStoreLayer,
  InMemoryWorkspaceStoreLayer,
  SyncedLogStore,
  SyncedLogStoreError,
} from "@pokedojo/logic";
import { Effect, Layer } from "effect";
import { RouterContextProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { AUTH_COOKIE_NAME } from "~/lib/auth/identity.server";

const DECK_HINT: NonNullable<SyncedLog["deckHint"]> = {
  archetype: { cards: ["sharpedo", "toxtricity"], id: "limitless:354/1", label: "Sharpedo Toxtricity" },
  decklist: "Pokémon: 4\n\nTrainer: 4\n\nEnergy: 4\n\nTotal Cards: 12\n",
  format: "TEF-30C",
  identity: null,
  opponentArchetype: null,
};

const { logs } = await Effect.runPromise(
  Effect.gen(function* () {
    return { logs: yield* SyncedLogStore };
  }).pipe(Effect.provide(InMemorySyncedLogStoreLayer.pipe(Layer.provideMerge(InMemoryWorkspaceStoreLayer)))),
);

vi.mock("~/lib/feature-flags.server", () => ({ requireFlag: async () => undefined }));

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  return {
    ...actual,
    SyncedLogStoreLive: (uid: string) =>
      uid === "broken" ? Layer.fail(new SyncedLogStoreError({ message: "down" })) : Layer.succeed(SyncedLogStore, logs),
  };
});

vi.mock("~/lib/firebase.client", () => ({
  auth: {},
  ensureUser: vi.fn(),
  resetAuthBootstrap: vi.fn(),
}));

vi.mock("~/lib/auth/identity.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/lib/auth/identity.server")>();
  return {
    ...actual,
    IdentityVerifierLive: Layer.succeed(actual.IdentityVerifier, {
      createSession: () => Effect.fail(new actual.IdentityError({ message: "unused", reason: "invalid" })),
      verifySession: (cookie: string) =>
        cookie.startsWith("user:")
          ? Effect.succeed({ email: "user@example.com", isAnonymous: false, uid: cookie.slice("user:".length) })
          : Effect.fail(new actual.IdentityError({ message: "bad", reason: "invalid" })),
    }),
  };
});

const { loader } = await import("~/routes/toolbelt.workshop.inbox-decklist");

const KEY = "a".repeat(64);

const logWithHint = (deckHint: SyncedLog["deckHint"]): SyncedLog => ({
  appVersion: "1.4.0",
  deckHint,
  gameId: null,
  id: KEY,
  origin: "tracker",
  parseError: null,
  playerName: null,
  preview: null,
  rawLog: "Setup\n",
  receivedAt: 2_500,
  savedAt: 2_000,
  status: "pending",
  tokenId: null,
});

const request = (options: { readonly cookie?: string; readonly logKey?: string } = {}) => {
  const search = new URLSearchParams(options.logKey === undefined ? {} : { logKey: options.logKey });
  return new Request(`http://localhost/toolbelt/workshop/inbox-decklist?${search.toString()}`, {
    headers: options.cookie === undefined ? {} : { cookie: `${AUTH_COOKIE_NAME}=${options.cookie}` },
  });
};

const args = (req: Request) => ({
  context: new RouterContextProvider(),
  params: {},
  pattern: "/toolbelt/workshop/inbox-decklist",
  request: req,
  url: new URL(req.url),
});

interface DataResponse {
  readonly data: unknown;
  readonly init: undefined | { readonly status?: number };
}

const isDataResponse = (value: unknown): value is DataResponse =>
  typeof value === "object" && value !== null && "data" in value && "init" in value;

const resultOf = (response: unknown): DataResponse =>
  isDataResponse(response) ? response : { data: null, init: undefined };

const statusOf = (response: DataResponse): number => response.init?.status ?? 200;

describe("inbox decklist route", () => {
  it("returns one pending log's decklist", async () => {
    await Effect.runPromise(logs.create(logWithHint(DECK_HINT)));
    const response = resultOf(await loader(args(request({ cookie: "user:u1", logKey: KEY }))));
    expect(statusOf(response)).toBe(200);
    expect(response.data).toEqual({ decklist: DECK_HINT.decklist });
  });

  it("answers not-found for a log without a hint", async () => {
    await Effect.runPromise(logs.create({ ...logWithHint(null), id: "b".repeat(64) }));
    const response = resultOf(await loader(args(request({ cookie: "user:u1", logKey: "b".repeat(64) }))));
    expect(statusOf(response)).toBe(404);
    expect(response.data).toEqual({ error: "not-found" });
  });

  it("rejects an invalid log key", async () => {
    const response = resultOf(await loader(args(request({ cookie: "user:u1", logKey: "nope" }))));
    expect(statusOf(response)).toBe(400);
    expect(response.data).toEqual({ error: "invalid" });
  });

  it("hides a hint from a visitor with no session", async () => {
    const response = resultOf(await loader(args(request({ logKey: KEY }))));
    expect(statusOf(response)).toBe(404);
  });

  it("soft-fails a store outage so the Inbox can show it inline", async () => {
    const response = resultOf(await loader(args(request({ cookie: "user:broken", logKey: KEY }))));
    expect(statusOf(response)).toBe(200);
    expect(response.data).toEqual({ error: "unavailable" });
  });
});
