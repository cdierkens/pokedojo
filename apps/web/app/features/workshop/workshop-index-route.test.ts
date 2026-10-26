// @vitest-environment node
import type { SyncedLog } from "@pokedojo/types";

import {
  InMemorySyncedLogStoreLayer,
  InMemoryWorkspaceStoreLayer,
  SyncedLogStore,
  SyncedLogStoreError,
  WorkspaceStore,
} from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { RouterContextProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AUTH_COOKIE_NAME } from "~/lib/auth/identity.server";

/**
 * Workshop index loader: the Inbox count rides along with the deck list and
 * never breaks it. A uid of `broken` gets a synced-log store that can't be
 * reached.
 */

const { logs, workspace } = await Effect.runPromise(
  Effect.gen(function* () {
    return { logs: yield* SyncedLogStore, workspace: yield* WorkspaceStore };
  }).pipe(Effect.provide(InMemorySyncedLogStoreLayer.pipe(Layer.provideMerge(InMemoryWorkspaceStoreLayer)))),
);

const syncedLogReads = vi.fn();

const trackerSyncOff = vi.hoisted(() => ({ value: false }));

vi.mock("~/lib/feature-flags.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/lib/feature-flags.server")>();
  const off = (flag: string) => trackerSyncOff.value && flag === "tracker-sync";
  return {
    ...actual,
    isEnabled: (flag: Parameters<typeof actual.isEnabled>[0], request?: Request) =>
      off(flag) ? Promise.resolve(false) : actual.isEnabled(flag, request),
    requireFlag: (flag: Parameters<typeof actual.requireFlag>[0], request: Request) =>
      off(flag) ? Promise.reject(new Response("Not Found", { status: 404 })) : actual.requireFlag(flag, request),
  };
});

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  return {
    ...actual,
    FormatWindowQueriesLayer: Layer.succeed(actual.FormatWindowQueries, {
      getCurrent: () => Effect.succeed(Option.none()),
    }),
    SyncedLogStoreLive: (uid: string) => {
      syncedLogReads(uid);
      return uid === "broken"
        ? Layer.fail(new SyncedLogStoreError({ message: "firestore down" }))
        : Layer.succeed(SyncedLogStore, logs);
    },
    WorkspaceStoreLive: () => Layer.succeed(WorkspaceStore, workspace),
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

const { loader } = await import("~/routes/toolbelt.workshop._index");

const log = (id: string): SyncedLog => ({
  appVersion: "1.4.0",
  deckHint: null,
  gameId: null,
  id,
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

await Effect.runPromise(
  Effect.all([
    logs.create(log("a".repeat(64))),
    logs.create(log("b".repeat(64))),
    workspace.saveDeck({
      archetype: null,
      createdAt: 1_000,
      currentVersionId: "v-1",
      format: "TEF-30C",
      id: "deck-1",
      name: "Dragapult",
      notes: "",
      parentDeckId: null,
      ruleset: { id: "standard", label: "Standard" },
      updatedAt: 1_000,
    }),
  ]),
);

const load = (options: { readonly cookie?: string; readonly host?: string } = {}) => {
  const req = new Request(`${options.host ?? "http://localhost"}/toolbelt/workshop`, {
    headers: options.cookie === undefined ? {} : { cookie: `${AUTH_COOKIE_NAME}=${options.cookie}` },
  });
  return loader({ context: new RouterContextProvider(), params: {}, pattern: "/toolbelt/workshop", request: req, url: new URL(req.url) });
};

afterEach(() => {
  vi.unstubAllEnvs();
  trackerSyncOff.value = false;
  syncedLogReads.mockClear();
});

describe("/toolbelt/workshop loader", () => {
  it("counts the Inbox for a signed-in user", async () => {
    expect(await load({ cookie: "user:u1" })).toMatchObject({
      currentFormatWindow: { status: "missing", window: null },
      inboxCount: 2,
      sessionUid: "u1",
    });
  });

  it("skips the count when the flag is off", async () => {
    trackerSyncOff.value = true;
    expect(await load({ cookie: "user:u1", host: "https://pokedojo.pro" })).toMatchObject({ inboxCount: 0 });
    expect(syncedLogReads).not.toHaveBeenCalled();
  });

  it("answers 0 for a guest", async () => {
    expect(await load()).toMatchObject({ inboxCount: 0, sessionUid: null });
    expect(syncedLogReads).not.toHaveBeenCalled();
  });

  it("still lists decks when the count fails", async () => {
    const loaded = await load({ cookie: "user:broken" });
    expect(loaded.inboxCount).toBe(0);
    expect(loaded.decks.map((deck) => deck.id)).toEqual(["deck-1"]);
  });
});
