import type { ArchetypeProfileDoc, CardFunctionQueries, CardSearch, CardSearchResult } from "@pokedojo/db";
import type { CardFunctionEntry } from "@pokedojo/types";

import { ArchetypeProfileQueries, CardFunctionQueries as CardFunctionQueriesTag, CardSearch as CardSearchTag } from "@pokedojo/db";
import { parseDecklist } from "@pokedojo/logic";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { auditDeck } from "./audit-program";

const drawEntry: CardFunctionEntry = {
  confidence: 0.95,
  function: "draw",
  primary: true,
  scope: null,
  source: "item",
  strength: 0.8,
  target: null,
};

const gustEntry: CardFunctionEntry = {
  confidence: 0.9,
  function: "gust",
  primary: true,
  scope: null,
  source: "supporter",
  strength: 0.7,
  target: null,
};

const card = (docId: string, name: string): CardSearchResult => ({
  abilities: null,
  attacks: null,
  category: null,
  dexId: null,
  docId,
  effect: null,
  energyType: null,
  evolveFrom: null,
  hp: null,
  image: null,
  liveCode: null,
  localId: null,
  name,
  rarity: null,
  regulationMark: null,
  resistances: null,
  retreat: null,
  searchTokens: [],
  setId: null,
  setName: "Test Set",
  stage: null,
  subtypes: null,
  suffix: null,
  trainerType: null,
  types: null,
  weaknesses: null,
});

const profile: ArchetypeProfileDoc = {
  archetype: "dragapult",
  coreCards: [
    {
      avgCopies: 2,
      category: "pokemon",
      name: "Dragapult ex",
      weightedInclusion: 1,
    },
    {
      avgCopies: 4,
      category: "trainer",
      name: "Ultra Ball",
      weightedInclusion: 0.8,
    },
  ],
  formatWindow: "standard",
  lastUpdated: "2026-09-19",
  parentArchetype: "Dragapult",
  sampleSize: 18,
  signatureCards: ["Dragapult ex"],
  totalWeightedLists: 10,
  variableCards: [],
  variantName: "Dragapult ex",
};

const decklistWithoutEnergy = `Pokémon: 3
2 Dragapult ex SFA 130
1 Mystery Pokémon SFA 999

Trainer: 4
4 Ultra Ball ASC 264

Total Cards: 7`;

const decklistWithEnergy = `Pokémon: 3
2 Dragapult ex SFA 130
1 Mystery Pokémon SFA 999

Trainer: 4
4 Ultra Ball ASC 264

Energy: 4
4 Basic {P} Energy SVE 5

Total Cards: 11`;

const makeLayer = () => {
  const refLookups: string[] = [];
  const cardSearch: CardSearch = {
    getByDocId: () => Effect.succeed(null),
    getByRef: (ref) => {
      refLookups.push(`${ref.setCode}-${ref.collectorNumber}`);
      if (ref.setCode === "SFA" && ref.collectorNumber === "130") return Effect.succeed(card("sv6a-130", "Dragapult ex"));
      if (ref.setCode === "ASC" && ref.collectorNumber === "264") return Effect.succeed(card("sv8pt5-264", "Ultra Ball"));
      return Effect.succeed(null);
    },
    getByRefs: () => Effect.succeed([]),
    listBasicEnergy: () => Effect.succeed([]),
    listStandard: () => Effect.succeed([]),
    searchByToken: () => Effect.succeed([]),
    searchByTokens: () => Effect.succeed([]),
  };
  const functions: CardFunctionQueries = {
    findByFunction: () => Effect.succeed([]),
    getForCard: () => Effect.succeed(null),
    getForCards: (docIds) => Effect.succeed(new Map(docIds.flatMap((docId) => {
      if (docId === "sv6a-130") return [[docId, [gustEntry]]];
      if (docId === "sv8pt5-264") return [[docId, [drawEntry]]];
      return [];
    }))),
    listAll: () => Effect.succeed(new Map()),
    listClassifiedIds: () => Effect.succeed(new Set()),
    listLowConfidence: () => Effect.succeed([]),
  };
  const layer = Layer.mergeAll(
    Layer.succeed(CardSearchTag, cardSearch),
    Layer.succeed(CardFunctionQueriesTag, functions),
    Layer.succeed(ArchetypeProfileQueries, { listAll: () => Effect.succeed([profile]) }),
  );
  return { layer, refLookups };
};

const runAudit = async (decklistText: string) => {
  const { layer, refLookups } = makeLayer();
  const result = await Effect.runPromise(auditDeck(parseDecklist(decklistText)).pipe(Effect.provide(layer)));
  return { refLookups, result };
};

describe("auditDeck", () => {
  it("resolves Live refs before fetching card functions", async () => {
    const { refLookups, result } = await runAudit(decklistWithoutEnergy);

    expect(refLookups).toEqual(["SFA-130", "SFA-999", "ASC-264"]);
    expect(result.radar.find((score) => score.axis === "draw-search")?.topContributors).toContain("Ultra Ball");
    expect(result.radar.find((score) => score.axis === "gust-targeting")?.topContributors).toContain("Dragapult ex");
  });

  it("counts classified cards separately from truly missing cards", async () => {
    const { result } = await runAudit(decklistWithoutEnergy);

    expect(result.unclassifiedCards).toEqual(["Mystery Pokémon"]);
    expect(result.unclassifiedCards).toHaveLength(1);
  });

  it("passes energy through as unclassified display names", async () => {
    const { result } = await runAudit(decklistWithEnergy);

    expect(result.unclassifiedCards).toContain("Psychic Energy");
  });

  it("matches the deck against archetype profiles", async () => {
    const { result } = await runAudit(decklistWithoutEnergy);

    expect(result.archetypeOverlay).toMatchObject({ archetype: "Dragapult ex", confidence: "exact" });
  });

  it("returns archetype sample size when profile has one", async () => {
    const { result } = await runAudit(decklistWithoutEnergy);

    expect(result.archetypeOverlay).toMatchObject({ sampleSize: 18 });
  });
});
