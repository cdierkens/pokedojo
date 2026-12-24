// @vitest-environment node
import type { Deck, DeckVersion, FormatWindowDoc } from "@pokedojo/types";

import { InMemoryWorkspaceStoreLayer, WorkspaceStore } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { RouterContextProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { AUTH_COOKIE_NAME } from "~/lib/auth/identity.server";

const WINDOW: FormatWindowDoc = {
  fetchedAt: new Date().toISOString(),
  label: "TEF-30C",
  ruleset: { id: "standard", label: "Standard" },
  sourceUrl: "https://limitlesstcg.com/decks",
};

const windowFailure = vi.hoisted(() => ({ value: false }));
const flagState = vi.hoisted(() => ({ cardSearch: true }));

const sharedStore = await Effect.runPromise(
  WorkspaceStore.pipe(Effect.provide(InMemoryWorkspaceStoreLayer)),
);
const SharedStoreLayer = Layer.succeed(WorkspaceStore, sharedStore);

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  return {
    ...actual,
    ArchetypeProfileQueriesLayer: Layer.succeed(actual.ArchetypeProfileQueries, {
      listAll: () => Effect.succeed([]),
    }),
    FormatWindowQueriesLayer: Layer.succeed(actual.FormatWindowQueries, {
      getCurrent: () =>
        windowFailure.value
          ? Effect.fail(new actual.FirestoreUnknownError("formatWindow.getCurrent", new Error("down")))
          : Effect.succeed(Option.some(WINDOW)),
    }),
    MatchupBaselineQueriesLayer: Layer.succeed(actual.MatchupBaselineQueries, {
      listForArchetype: () => Effect.succeed([]),
    }),
    WorkspaceStoreLive: () => SharedStoreLayer,
  };
});

vi.mock("~/lib/feature-flags.server", () => ({
  isEnabled: async () => flagState.cardSearch,
}));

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

const { loader } = await import("~/routes/toolbelt.workshop.$deckId._index");

const DECK: Deck = {
  archetype: null,
  createdAt: 1,
  currentVersionId: "v1",
  format: "TEF-30C",
  id: "deck-1",
  name: "Dragapult",
  notes: "",
  parentDeckId: null,
  ruleset: { id: "standard", label: "Standard" },
  updatedAt: 1,
};

const VERSION: DeckVersion = {
  changeNote: null,
  createdAt: 1,
  deckId: "deck-1",
  decklist: {
    sections: [
      {
        entries: [{ count: 4, name: "Scyther", ref: { collectorNumber: "1", setCode: "TEF" } }],
        type: "Pokémon",
      },
    ],
  },
  id: "v1",
};

const EMPTY_DECK: Deck = {
  ...DECK,
  currentVersionId: "v-empty",
  id: "deck-empty",
  name: "Empty",
};

const EMPTY_VERSION: DeckVersion = {
  ...VERSION,
  deckId: "deck-empty",
  decklist: { sections: [] },
  id: "v-empty",
};

await Effect.runPromise(
  Effect.gen(function* () {
    const store = yield* WorkspaceStore;
    yield* store.saveDeck(DECK);
    yield* store.saveDeckVersion(VERSION);
    yield* store.saveDeck(EMPTY_DECK);
    yield* store.saveDeckVersion(EMPTY_VERSION);
  }).pipe(Effect.provide(SharedStoreLayer)),
);

const load = (deckId = "deck-1") => {
  const request = new Request(`http://localhost/toolbelt/workshop/${deckId}`, {
    headers: { cookie: `${AUTH_COOKIE_NAME}=session:alice` },
  });
  return loader({
    context: new RouterContextProvider(),
    params: { deckId },
    pattern: "/toolbelt/workshop/:deckId",
    request,
    url: new URL(request.url),
  });
};

describe("deck detail loader", () => {
  it("returns the current window and candidate labels alongside the deck", async () => {
    windowFailure.value = false;
    const data = await load();
    expect(data.detail?.deck.id).toBe("deck-1");
    expect(data.currentFormatWindow).toEqual({ status: "available", window: WINDOW });
    expect(data.candidateFormats[0]).toBe("TEF-30C");
  });

  it("still returns the deck when the current-window query fails", async () => {
    windowFailure.value = true;
    const data = await load();
    expect(data.detail?.deck.id).toBe("deck-1");
    expect(data.currentFormatWindow).toEqual({ status: "missing", window: null });
  });

  it("returns no candidates for an empty current version", async () => {
    windowFailure.value = false;
    const data = await load("deck-empty");
    expect(data.detail?.deck.id).toBe("deck-empty");
    expect(data.candidateFormats).toEqual([]);
  });

  it("returns cardSearchEnabled false when the card-search flag is off", async () => {
    flagState.cardSearch = false;
    const data = await load();
    flagState.cardSearch = true;
    expect(data.cardSearchEnabled).toBe(false);
  });
});
