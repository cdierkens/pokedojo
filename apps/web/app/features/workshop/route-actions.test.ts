// @vitest-environment node
import { InMemorySyncedLogStoreLayer, InMemoryWorkspaceStoreLayer, WorkspaceStore } from "@pokedojo/logic";
import { Effect, Layer } from "effect";
import { RouterContextProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ActionResult } from "~/lib/workshop.server";

import { AUTH_COOKIE_NAME } from "~/lib/auth/identity.server";

/**
 * Route actions end to end: form decoding per intent, status mapping,
 * redirects. The uid-scoped Firestore store and the Admin SDK verifier are
 * swapped for the in-memory store and a cookie-string verifier; everything
 * else is the real code path.
 */

// One shared store instance per test file; the in-memory layer builds a fresh store per provide.
const sharedStore = await Effect.runPromise(WorkspaceStore.pipe(Effect.provide(InMemoryWorkspaceStoreLayer)));
const SharedStoreLayer = Layer.succeed(WorkspaceStore, sharedStore);

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  return {
    ...actual,
    ArchetypeProfileQueriesLayer: Layer.succeed(actual.ArchetypeProfileQueries, {
      listAll: () => Effect.succeed([]),
    }),
    // A fresh Synced log store per request, writing Games into the shared workspace.
    SyncedLogStoreLive: () => InMemorySyncedLogStoreLayer.pipe(Layer.provide(SharedStoreLayer)),
    WorkspaceStoreLive: () => SharedStoreLayer,
  };
});

// The route modules transitively import the browser Firebase SDK, which needs an API key at load time.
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
        cookie.startsWith("session:")
          ? Effect.succeed({ email: null, isAnonymous: true, uid: cookie.slice("session:".length) })
          : Effect.fail(new actual.IdentityError({ message: "bad", reason: "invalid" })),
    }),
  };
});

const { action: indexAction } = await import("~/routes/toolbelt.workshop._index");
const { action: deckAction } = await import("~/routes/toolbelt.workshop.$deckId._index");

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
me drew Slowking.
me evolved Slowpoke to Slowking in the Active Spot.
me's Slowking used Seek Inspiration on Opponent's Snorunt for 110 damage.
Opponent's Snorunt was Knocked Out!
me took a Prize card.
All Prize cards taken. me wins.
`;

const AMBIGUOUS_LOG = `Setup
Izunzun chose tails for the opening coin flip.
cdierkens won the coin toss.
cdierkens decided to go first.
Izunzun drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
Izunzun played Munkidori to the Active Spot.
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew a card.
cdierkens ended their turn.

Izunzun's Turn
Izunzun drew a card.
Izunzun ended their turn.
`;

const post = (
  url: string,
  fields: Record<string, File | string>,
  options: { readonly cookie?: null | string; readonly headers?: Record<string, string> } = {},
) => {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  const cookie = options.cookie === undefined ? "session:alice" : options.cookie;
  return new Request(`http://localhost${url}`, {
    body,
    headers: {
      "sec-fetch-site": "same-origin",
      ...(cookie === null ? {} : { cookie: `${AUTH_COOKIE_NAME}=${cookie}` }),
      ...options.headers,
    },
    method: "POST",
  });
};

const args = (request: Request, params: Record<string, string> = {}) => ({
  context: new RouterContextProvider(),
  params,
  pattern: "/toolbelt/workshop",
  request,
  url: new URL(request.url),
});

const resultOf = async <A>(response: unknown): Promise<{ readonly result: ActionResult<A>; readonly status: number }> => {
  if (response !== null && typeof response === "object" && "data" in response && "init" in response) {
    const init = response.init;
    const status = init !== null && typeof init === "object" && "status" in init && typeof init.status === "number" ? init.status : 200;
    return { result: Object(response.data), status };
  }
  return Promise.reject(new Error(`expected action data, got ${String(response)}`));
};

const storeList = () => Effect.runPromise(sharedStore.listDecks);

const createDeck = async (name = "Deck") => {
  const response = await indexAction(args(post("/toolbelt/workshop", { intent: "create-deck", name })));
  if (!(response instanceof Response)) return Promise.reject(new Error("expected redirect"));
  const location = response.headers.get("location") ?? "";
  return { deckId: location.split("/").at(-1) ?? "", location };
};

beforeEach(async () => {
  const decks = await storeList();
  await Effect.runPromise(Effect.forEach(decks, (deck) => sharedStore.deleteDeck(deck.id)));
});

describe("workshop index action", () => {
  it("refuses a cross-site request with 403 before reading the body", async () => {
    const request = post("/toolbelt/workshop", { intent: "create-deck" }, { headers: { "sec-fetch-site": "cross-site" } });
    const { result, status } = await resultOf(await indexAction(args(request)));
    expect(status).toBe(403);
    expect(result).toMatchObject({ ok: false, reason: "forbidden" });
    expect(request.bodyUsed).toBe(false);
  });

  it("reports an expired session inline with 401", async () => {
    const request = post("/toolbelt/workshop", { intent: "create-deck" }, { cookie: null });
    const { result, status } = await resultOf(await indexAction(args(request)));
    expect(status).toBe(401);
    expect(result).toMatchObject({ ok: false, reason: "unauthenticated" });
    expect(request.bodyUsed).toBe(false);
  });

  it("rejects an unknown intent with 400", async () => {
    const { result, status } = await resultOf(
      await indexAction(args(post("/toolbelt/workshop", { intent: "nope" }))),
    );
    expect(status).toBe(400);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("creates a deck and redirects to it", async () => {
    const { deckId, location } = await createDeck("Slowking");
    expect(location).toBe(`/toolbelt/workshop/${deckId}`);
    const decks = await storeList();
    expect(decks.map((deck) => deck.name)).toEqual(["Slowking"]);
  });

  it("deletes a deck", async () => {
    const { deckId } = await createDeck();
    const { result } = await resultOf(
      await indexAction(args(post("/toolbelt/workshop", { deckId, intent: "delete-deck" }))),
    );
    expect(result.ok).toBe(true);
    expect(await storeList()).toEqual([]);
  });

  it("imports a bundle and reports what it restored", async () => {
    const bundle = JSON.stringify({
      decks: [
        {
          archetype: null,
          createdAt: 1,
          currentVersionId: "v1",
          format: "standard",
          id: "d1",
          name: "Imported",
          notes: "",
          parentDeckId: null,
          updatedAt: 1,
        },
      ],
      exportedAt: 1,
      games: [],
      version: 2,
      versions: [{ changeNote: null, createdAt: 1, deckId: "d1", decklist: { sections: [] }, id: "v1" }],
    });
    const { result, status } = await resultOf(
      await indexAction(
      args(
        post("/toolbelt/workshop", { bundle: new File([bundle], "backup.json", { type: "application/json" }), intent: "import-bundle" }),
        ),
      ),
    );
    expect(status).toBe(200);
    expect(result).toEqual({ ok: true, value: { decks: 1, duplicates: 0, games: 0, orphaned: 0, versions: 1 } });
  });

  it("rejects a non-JSON bundle with 400 and a non-backup with 422", async () => {
    const notJson = await resultOf(
      await indexAction(
      args(
        post("/toolbelt/workshop", { bundle: new File(["{nope"], "bad.json"), intent: "import-bundle" }),
        ),
      ),
    );
    expect(notJson.status).toBe(400);
    const notBundle = await resultOf(
      await indexAction(
      args(
        post("/toolbelt/workshop", { bundle: new File(['{"hello":1}'], "other.json"), intent: "import-bundle" }),
        ),
      ),
    );
    expect(notBundle.status).toBe(422);
  });
});

describe("workshop deck action", () => {
  const run = (deckId: string, fields: Record<string, string>) =>
    deckAction(args(post(`/toolbelt/workshop/${deckId}`, fields), { deckId }));

  it("saves the deck and returns the updated deck", async () => {
    const { deckId } = await createDeck("Before");
    const { result, status } = await resultOf(
      await run(deckId, { decklistText: "Pokémon: 1\n1 Slowking SCR 58", intent: "save-deck", name: "After", notes: "n" }),
    );
    expect(status).toBe(200);
    expect(result).toMatchObject({ ok: true, value: { id: deckId, name: "After", notes: "n" } });
  });

  it("returns 404 inline when the deck is not in the workspace", async () => {
    const { result, status } = await resultOf(await run("missing", { intent: "save-deck", name: "x" }));
    expect(status).toBe(404);
    expect(result).toMatchObject({ ok: false, reason: "not-found" });
  });

  it("adds a game and redirects to it", async () => {
    const { deckId } = await createDeck();
    const response = await run(deckId, { intent: "add-game", rawLog: RAW_LOG });
    expect(response instanceof Response && response.headers.get("location")?.startsWith(`/toolbelt/workshop/${deckId}/game-`)).toBe(true);
  });

  it("answers an ambiguous log with the candidate names, then saves once one is chosen", async () => {
    const { deckId } = await createDeck();
    const { result } = await resultOf(await run(deckId, { intent: "add-game", rawLog: AMBIGUOUS_LOG }));
    expect(result).toEqual({ ok: true, value: { _tag: "ambiguous", names: ["cdierkens", "Izunzun"] } });

    const response = await run(deckId, { intent: "add-game", localPlayerName: "cdierkens", rawLog: AMBIGUOUS_LOG });
    expect(response instanceof Response && response.status).toBe(302);
  });

  it("rejects a blank log with 400 and an unreadable one with 422", async () => {
    const { deckId } = await createDeck();
    const blank = await resultOf(await run(deckId, { intent: "add-game", rawLog: "   \n" }));
    expect(blank.status).toBe(400);
    const unreadable = await resultOf(await run(deckId, { intent: "add-game", rawLog: "definitely not a log" }));
    expect(unreadable.status).toBe(422);
    expect(unreadable.result).toMatchObject({ ok: false, reason: "unprocessable" });
  });

  it("confirms and deletes a game only through a deck in its lineage", async () => {
    const { deckId } = await createDeck();
    const { deckId: otherId } = await createDeck("Other");
    const redirect = await run(deckId, { intent: "add-game", rawLog: RAW_LOG });
    const gameId = redirect instanceof Response ? (redirect.headers.get("location") ?? "").split("/").at(-1) ?? "" : "";

    const wrongDeck = await resultOf(await run(otherId, { gameId, intent: "confirm-archetype", value: "Charizard ex" }));
    expect(wrongDeck.status).toBe(404);

    const confirmed = await resultOf(await run(deckId, { gameId, intent: "confirm-archetype", value: "Charizard ex" }));
    expect(confirmed.result).toMatchObject({ ok: true, value: { opponentArchetype: "Charizard ex" } });

    const wrongDelete = await resultOf(await run(otherId, { gameId, intent: "delete-game" }));
    expect(wrongDelete.status).toBe(404);

    const deleted = await resultOf(await run(deckId, { gameId, intent: "delete-game" }));
    expect(deleted.result.ok).toBe(true);
  });
});
