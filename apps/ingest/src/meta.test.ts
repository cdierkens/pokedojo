import { HttpClient, HttpClientResponse } from "@effect/platform";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { createMockFirestore, mockFirestoreLayer } from "./firestore-client.mock.js";
import { MetaService, MetaServiceLive } from "./meta.js";

/**
 * Creates a mock HttpClient layer that returns pre-defined JSON responses.
 */
function mockHttpClient(responses: Map<string, unknown>) {
  const mockClient = HttpClient.make((_request, url) => {
    const fullUrl = url.toString();
    const matchedKey = [...responses.keys()].find((k) => fullUrl.includes(k));
    if (!matchedKey) {
      return Effect.die(new Error(`Unexpected request: ${fullUrl}`));
    }
    const body = responses.get(matchedKey);
    return Effect.succeed(
      HttpClientResponse.fromWeb(
        _request,
        new Response(JSON.stringify(body), {
          headers: { "content-type": "application/json" },
          status: 200,
        })
      )
    );
  });

  return Layer.succeed(HttpClient.HttpClient, mockClient);
}

describe("MetaService", () => {
  it("syncs tournaments and standings to Firestore", async () => {
    const mockFs = createMockFirestore();

    const tournamentData = [
      {
        date: new Date().toISOString().split("T")[0],
        format: "STANDARD",
        game: "PTCG",
        id: "test-tournament-1",
        name: "Test Regional",
        players: 128,
      },
    ];

    const standingsData = [
      {
        deck: { id: "lost-zone", name: "Lost Zone Box" },
        decklist: {
          energy: [{ count: 4, name: "Water Energy" }],
          pokemon: [{ count: 4, name: "Comfey", number: "079", set: "LOR" }],
          trainer: [{ count: 4, name: "Battle VIP Pass" }],
        },
        name: "Player One",
        placing: 1,
        player: "player-one",
      },
      {
        deck: null,
        decklist: null,
        name: "Player Far",
        placing: 64,
        player: "player-far",
      },
    ];

    const responses = new Map<string, unknown>([
      ["format=STANDARD", tournamentData],
      ["standings", standingsData],
    ]);

    const program = Effect.gen(function* () {
      const service = yield* MetaService;
      return yield* service.syncRecentTournaments(30);
    });

    const result = await Effect.runPromise(
      program.pipe(
        Effect.provide(MetaServiceLive),
        Effect.provide(mockHttpClient(responses)),
        Effect.provide(mockFirestoreLayer(mockFs))
      )
    );

    // Should return count of standings synced
    expect(result).toBe(1); // Only placing <= 32 with non-null decklist

    // Tournament doc was written
    expect(mockFs.sets).toContainEqual(
      expect.objectContaining({
        collection: "tournaments",
        id: "test-tournament-1",
      })
    );

    // Standing was batch-committed (placing 1 has a decklist)
    expect(mockFs.commits).toContainEqual(
      expect.objectContaining({
        collection: "standings",
        id: "test-tournament-1_1",
      })
    );

    // Player 64 was excluded (placing > 32)
    expect(mockFs.commits).not.toContainEqual(
      expect.objectContaining({
        id: "test-tournament-1_64",
      })
    );
  });

  it("filters tournaments outside date range", async () => {
    const mockFs = createMockFirestore();

    const oldDate = new Date();
    oldDate.setDate(oldDate.getDate() - 60);

    const tournamentData = [
      {
        date: oldDate.toISOString().split("T")[0],
        format: "STANDARD",
        game: "PTCG",
        id: "old-tournament",
        name: "Old Regional",
        players: 64,
      },
    ];

    const responses = new Map<string, unknown>([
      ["format=STANDARD", tournamentData],
    ]);

    const program = Effect.gen(function* () {
      const service = yield* MetaService;
      return yield* service.syncRecentTournaments(30);
    });

    const result = await Effect.runPromise(
      program.pipe(
        Effect.provide(MetaServiceLive),
        Effect.provide(mockHttpClient(responses)),
        Effect.provide(mockFirestoreLayer(mockFs))
      )
    );

    expect(result).toBe(0);
    expect(mockFs.sets).toHaveLength(0);
    expect(mockFs.commits).toHaveLength(0);
  });
});
