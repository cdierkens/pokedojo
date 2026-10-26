// @vitest-environment node
import type { TrackerTokenCrypto } from "@pokedojo/logic";
import type { Deck, SyncedLog } from "@pokedojo/types";

import {
  InMemorySyncedLogStoreLayer,
  InMemoryWorkspaceStoreLayer,
  makeInMemoryTrackerTokenStore,
  SyncedLogStore,
  SyncedLogStoreError,
  TrackerTokenStore,
  WorkspaceStore,
} from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { createHash, randomBytes } from "node:crypto";
import { RouterContextProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AUTH_COOKIE_NAME } from "~/lib/auth/identity.server";

/**
 * Inbox route wiring: flag gate, identity, mutation guard, and the Firestore
 * stores swapped for shared in-memory stores. A uid of `broken` gets a
 * synced-log store whose layer fails, standing in for a Firestore outage.
 */

const CRYPTO: TrackerTokenCrypto = {
  generateToken: () => `pdj_${randomBytes(32).toString("base64url")}`,
  hashToken: (token) => createHash("sha256").update(token).digest("hex"),
};

const { logs, tokens, workspace } = await Effect.runPromise(
  Effect.gen(function* () {
    return {
      logs: yield* SyncedLogStore,
      tokens: yield* makeInMemoryTrackerTokenStore(CRYPTO),
      workspace: yield* WorkspaceStore,
    };
  }).pipe(Effect.provide(InMemorySyncedLogStoreLayer.pipe(Layer.provideMerge(InMemoryWorkspaceStoreLayer)))),
);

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
    ArchetypeProfileQueriesLayer: Layer.succeed(actual.ArchetypeProfileQueries, {
      listAll: () => Effect.succeed([]),
    }),
    FormatWindowQueriesLayer: Layer.succeed(actual.FormatWindowQueries, {
      getCurrent: () => Effect.succeed(Option.none()),
    }),
    SyncedLogStoreLive: (uid: string) =>
      uid === "broken"
        ? Layer.fail(new SyncedLogStoreError({ message: "firestore down" }))
        : Layer.succeed(SyncedLogStore, logs),
    TrackerTokenStoreLive: Layer.succeed(TrackerTokenStore, tokens),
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

const { action, loader } = await import("~/routes/toolbelt.workshop.inbox");

const RAW_LOG = `Setup
Opponent chose tails for the opening coin flip.
me won the coin toss.
me decided to go first.
me drew 7 cards for the opening hand.
- 7 drawn cards.
   • Slowpoke, Slowking, Ultra Ball, Basic Psychic Energy, Basic Psychic Energy, Poké Pad, Kyurem
Opponent drew 7 cards for the opening hand.
- 7 drawn cards.
me played Slowpoke to the Active Spot.
Opponent played Snorunt to the Active Spot.

me's Turn
me drew Basic Psychic Energy.
me ended their turn.
`;

const deck: Deck = {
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
};

await Effect.runPromise(
  Effect.all([
    workspace.saveDeck(deck),
    workspace.saveDeckVersion({ changeNote: null, createdAt: 1_000, deckId: deck.id, decklist: { sections: [] }, id: "v-1" }),
  ]),
);

let keySeed = 0;
const pendingLog = (): SyncedLog => {
  keySeed += 1;
  return {
    appVersion: "1.4.0",
    deckHint: null,
    gameId: null,
    id: keySeed.toString(16).padStart(64, "0"),
    origin: "tracker",
    parseError: null,
    playerName: null,
    preview: null,
    rawLog: RAW_LOG,
    receivedAt: 2_500,
    savedAt: 2_000 + keySeed,
    status: "pending",
    tokenId: null,
  };
};

const seed = async () => {
  const log = pendingLog();
  await Effect.runPromise(logs.create(log));
  return log.id;
};

const request = (
  options: {
    readonly cookie?: string;
    readonly fields?: Record<string, readonly string[] | string>;
    readonly host?: string;
    readonly site?: string;
  } = {},
) => {
  const headers = {
    ...(options.cookie === undefined ? {} : { cookie: `${AUTH_COOKIE_NAME}=${options.cookie}` }),
    "sec-fetch-site": options.site ?? "same-origin",
  };
  const url = `${options.host ?? "http://localhost"}/toolbelt/workshop/inbox`;
  if (options.fields === undefined) return new Request(url, { headers });
  const body = new FormData();
  for (const [key, value] of Object.entries(options.fields)) {
    for (const item of typeof value === "string" ? [value] : value) body.append(key, item);
  }
  return new Request(url, { body, headers, method: "POST" });
};

const args = (req: Request) => ({
  context: new RouterContextProvider(),
  params: {},
  pattern: "/toolbelt/workshop/inbox",
  request: req,
  url: new URL(req.url),
});

const resultOf = (response: unknown): { readonly result: unknown; readonly status: number } => {
  if (response !== null && typeof response === "object" && "data" in response && "init" in response) {
    const init = response.init;
    const status = init !== null && typeof init === "object" && "status" in init && typeof init.status === "number" ? init.status : 200;
    return { result: response.data, status };
  }
  return { result: response, status: -1 };
};

const thrownStatus = async (run: () => Promise<unknown>) =>
  run().then(
    () => -1,
    (error: unknown) => (error instanceof Response ? error.status : -2),
  );

const statusOf = (key: string) =>
  Effect.runPromise(logs.get(key).pipe(Effect.map(Option.match({ onNone: () => "missing", onSome: (log) => log.status }))));

afterEach(() => {
  vi.unstubAllEnvs();
  trackerSyncOff.value = false;
});

describe("/toolbelt/workshop/inbox", () => {
  it("is a 404 when the flag is off", async () => {
    trackerSyncOff.value = true;
    const host = "https://pokedojo.pro";
    expect(await thrownStatus(() => loader(args(request({ cookie: "user:u1", host }))))).toBe(404);
    expect(
      await thrownStatus(() => action(args(request({ cookie: "user:u1", fields: { intent: "dismiss", logKey: "a".repeat(64) }, host })))),
    ).toBe(404);
  });

  it("gives a guest the empty Inbox", async () => {
    expect(await loader(args(request()))).toEqual({ data: { decks: [], rows: [] }, sessionUid: null });
  });

  it("lists pending logs and decks for a signed-in user", async () => {
    const key = await seed();
    const loaded = await loader(args(request({ cookie: "user:u1" })));
    expect(loaded.sessionUid).toBe("u1");
    expect(loaded.data.decks).toEqual([{ id: "deck-1", name: "Dragapult" }]);
    expect(loaded.data.rows.map((row) => row.logKey)).toContain(key);
  });

  it("assigns a log to a deck", async () => {
    const key = await seed();
    const { result, status } = resultOf(
      await action(args(request({ cookie: "user:u1", fields: { deckId: "deck-1", intent: "assign", logKey: key } }))),
    );
    expect(status).toBe(200);
    expect(result).toMatchObject({ deckId: "deck-1", intent: "assign", ok: true, outcomes: [{ _tag: "assigned", logKey: key }] });
    expect(await statusOf(key)).toBe("assigned");
  });

  it("dismisses logs", async () => {
    const key = await seed();
    const { result, status } = resultOf(await action(args(request({ cookie: "user:u1", fields: { intent: "dismiss", logKey: key } }))));
    expect(status).toBe(200);
    expect(result).toEqual({ dismissed: 1, intent: "dismiss", ok: true });
    expect(await statusOf(key)).toBe("dismissed");
  });

  it("refuses cross-site and unauthenticated mutations", async () => {
    const key = await seed();
    const fields = { intent: "dismiss", logKey: key };
    expect(resultOf(await action(args(request({ cookie: "user:u1", fields, site: "cross-site" }))))).toMatchObject({
      result: { ok: false, reason: "forbidden" },
      status: 403,
    });
    expect(resultOf(await action(args(request({ fields }))))).toMatchObject({
      result: { ok: false, reason: "unauthenticated" },
      status: 401,
    });
    expect(await statusOf(key)).toBe("pending");
  });

  it("answers 503 when the synced-log store is down", async () => {
    expect(await thrownStatus(() => loader(args(request({ cookie: "user:broken" }))))).toBe(503);
    expect(
      resultOf(await action(args(request({ cookie: "user:broken", fields: { intent: "dismiss", logKey: "a".repeat(64) } })))),
    ).toMatchObject({ result: { ok: false, reason: "unavailable" }, status: 503 });
  });
});
