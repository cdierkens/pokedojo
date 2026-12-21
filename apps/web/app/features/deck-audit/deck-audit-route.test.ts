// @vitest-environment node
import type { DeckIdentityResult, ParsedDecklist } from "@pokedojo/logic";

import { Effect, Layer } from "effect";
import { RouterContextProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const FAKE_RESULT: DeckIdentityResult = {
  coaching: [],
  orphans: [],
  radar: [],
  unclassifiedCards: [],
};

const auditDeckMock = vi.hoisted(() =>
  vi.fn<(parsed: ParsedDecklist) => Effect.Effect<DeckIdentityResult>>(),
);

vi.mock("~/features/deck-audit/audit-program", () => ({
  auditDeck: auditDeckMock,
}));

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  return {
    ...actual,
    ArchetypeProfileQueriesLayer: Layer.empty,
    CardFunctionQueriesLayer: Layer.empty,
    CardSearchLive: Layer.empty,
  };
});

vi.mock("~/lib/firebase.client", () => ({
  auth: {},
  ensureUser: vi.fn(),
  resetAuthBootstrap: vi.fn(),
}));

const { action } = await import("~/routes/toolbelt.deck-audit");

const callAction = (decklist: string) => {
  const body = new FormData();
  body.set("decklist", decklist);
  const request = new Request("http://localhost/toolbelt/deck-audit", { body, method: "POST" });
  return action({
    context: new RouterContextProvider(),
    params: {},
    pattern: "/toolbelt/deck-audit",
    request,
    url: new URL(request.url),
  });
};

beforeEach(() => {
  auditDeckMock.mockReset();
  auditDeckMock.mockImplementation(() => Effect.succeed(FAKE_RESULT));
});

describe("Deck Identity Radar action", () => {
  it("rejects headerless malformed input inline with line details and no audit call", async () => {
    const result = await callAction("4 Exeggcute SVI 1");

    expect(result).toHaveProperty("error");
    expect(result).not.toHaveProperty("result");
    expect(result).toMatchObject({ error: expect.stringContaining("Line 1") });
    expect(result).toMatchObject({ error: expect.stringContaining("4 Exeggcute SVI 1") });
    expect(auditDeckMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed line after a section header inline with line details and no audit call", async () => {
    const result = await callAction("Pokémon: 2\n2 Boss's Orders PAL");

    expect(result).toHaveProperty("error");
    expect(result).not.toHaveProperty("result");
    expect(result).toMatchObject({ error: expect.stringContaining("Line 2") });
    expect(result).toMatchObject({ error: expect.stringContaining("2 Boss's Orders PAL") });
    expect(auditDeckMock).not.toHaveBeenCalled();
  });

  it("passes a valid 30C parsed decklist to auditDeck and returns a result", async () => {
    const result = await callAction("Pokémon: 4\n4 Exeggcute 30C 1");

    expect(auditDeckMock).toHaveBeenCalledTimes(1);
    const parsedArg = auditDeckMock.mock.calls[0]?.[0];
    expect(parsedArg?.errors).toEqual([]);
    expect(parsedArg?.sections).toEqual([
      {
        declaredCount: 4,
        entries: [{ count: 4, name: "Exeggcute", ref: { collectorNumber: "1", setCode: "30C" } }],
        type: "Pokémon",
      },
    ]);
    expect(result).toMatchObject({ result: FAKE_RESULT });
    expect(result).not.toHaveProperty("error");
  });

  it("keeps clean valid input behavior unchanged", async () => {
    const result = await callAction("Pokémon: 1\n1 Slowking SCR 58");

    expect(auditDeckMock).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ result: FAKE_RESULT });
  });
});
