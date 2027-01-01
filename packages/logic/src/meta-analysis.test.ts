import { describe, expect, it } from "vitest";

import type { ArchetypeProfile, Decklist } from "./meta-analysis.js";

import {
  computeTechPieces,
  computeUniversalStaples,
  DEFAULT_EVENT_WEIGHTS,
  rankArchetypes,
  rankArchetypesWeighted,
  renderReport,
} from "./meta-analysis.js";

function deck(
  archetype: string,
  cards: { count?: number; name: string }[],
  placement?: number,
): Decklist {
  return {
    archetype,
    cards: cards.map((c) => ({ category: "trainer", count: c.count ?? 1, name: c.name })),
    placement: placement ?? null,
  };
}

describe("rankArchetypes", () => {
  it("counts and sorts by frequency", () => {
    const decks = [
      deck("Dragapult", [{ name: "A" }]),
      deck("Dragapult", [{ name: "A" }]),
      deck("Charizard", [{ name: "A" }]),
    ];
    const ranked = rankArchetypes(decks);
    expect(ranked[0]).toEqual(
      expect.objectContaining({ archetype: "Dragapult", count: 2 }),
    );
    expect(ranked[1]).toEqual(
      expect.objectContaining({ archetype: "Charizard", count: 1 }),
    );
  });

  it("captures top 3 placements", () => {
    const decks = [
      deck("Dragapult", [{ name: "A" }], 5),
      deck("Dragapult", [{ name: "A" }], 1),
      deck("Dragapult", [{ name: "A" }], 3),
      deck("Dragapult", [{ name: "A" }], 20),
    ];
    const ranked = rankArchetypes(decks);
    expect(ranked[0].topPlacements).toEqual([1, 3, 5]);
  });
});

describe("rankArchetypesWeighted", () => {
  function wdeck(
    archetype: string,
    opts: { daysAgo?: number; eventType?: string; placement?: number } = {},
  ): Decklist {
    return {
      archetype,
      cards: [{ category: "trainer", count: 1, name: "Ultra Ball" }],
      daysAgo: opts.daysAgo,
      eventType: opts.eventType,
      placement: opts.placement ?? null,
    };
  }

  it("worlds decklist outweighs a regional decklist by the event-weight ratio", () => {
    const decks = [
      wdeck("Worlds Archetype", { eventType: "worlds", placement: 32 }),
      wdeck("Regional Archetype", { eventType: "regional", placement: 32 }),
    ];
    const ranked = rankArchetypesWeighted(decks);
    expect(ranked[0].archetype).toBe("Worlds Archetype");
    const worldsScore = ranked[0].score;
    const regionalScore = ranked[1].score;
    const ratio = DEFAULT_EVENT_WEIGHTS.worlds / DEFAULT_EVENT_WEIGHTS.regional;
    expect(worldsScore / regionalScore).toBeCloseTo(ratio);
  });

  it("first place beats a top-32 finish for the same event", () => {
    const decks = [
      wdeck("Winner", { eventType: "regional", placement: 1 }),
      wdeck("Also Ran", { eventType: "regional", placement: 32 }),
    ];
    const ranked = rankArchetypesWeighted(decks);
    expect(ranked[0].archetype).toBe("Winner");
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
  });

  it("applies recency decay so older results score lower", () => {
    const decks = [
      wdeck("Fresh", { daysAgo: 0, eventType: "regional", placement: 1 }),
      wdeck("Stale", { daysAgo: 120, eventType: "regional", placement: 1 }),
    ];
    const ranked = rankArchetypesWeighted(decks);
    expect(ranked[0].archetype).toBe("Fresh");
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score * 2);
  });

  it("treats unknown/missing event types as low-weight (special) fallback", () => {
    const decks = [
      wdeck("Known", { eventType: "regional", placement: 32 }),
      wdeck("Missing", { placement: 32 }),
    ];
    const ranked = rankArchetypesWeighted(decks);
    expect(ranked[0].archetype).toBe("Known");
  });

  it("aggregates score across decklists per archetype", () => {
    const decks = [
      wdeck("Big", { eventType: "regional", placement: 1 }),
      wdeck("Big", { eventType: "regional", placement: 1 }),
      wdeck("Small", { eventType: "worlds", placement: 32 }),
    ];
    const ranked = rankArchetypesWeighted(decks);
    const big = ranked.find((r) => r.archetype === "Big");
    expect(big).toBeDefined();
    expect(big?.count).toBe(2);
  });
});

describe("computeUniversalStaples", () => {
  it("returns cards appearing in >= threshold of tier-1 decks", () => {
    const decks: Decklist[] = [];
    for (let i = 0; i < 8; i++) decks.push(deck("Dragapult", [{ name: "Ultra Ball" }]));
    for (let i = 0; i < 2; i++) decks.push(deck("Dragapult", [{ name: "Other" }]));

    const staples = computeUniversalStaples(decks, { threshold: 0.7, tier1Size: 1 });
    expect(staples).toHaveLength(1);
    expect(staples[0].cardName).toBe("Ultra Ball");
    expect(staples[0].presenceRate).toBeCloseTo(0.8);
    expect(staples[0].tier1Count).toBe(8);
  });

  it("only counts tier-1 archetypes", () => {
    const decks = [
      deck("Top", [{ name: "A" }]),
      deck("Top", [{ name: "A" }]),
      deck("Top", [{ name: "A" }]),
      deck("Bottom", [{ name: "B" }]),
      deck("Bottom", [{ name: "B" }]),
    ];
    const staples = computeUniversalStaples(decks, { threshold: 1.0, tier1Size: 1 });
    expect(staples.map((s) => s.cardName)).toEqual(["A"]);
  });

  it("deduplicates repeated cards within one deck", () => {
    const decks = [
      { archetype: "X", cards: [
        { category: "trainer", count: 4, name: "A" },
        { category: "trainer", count: 2, name: "A" },
      ], placement: null },
    ] satisfies Decklist[];
    const staples = computeUniversalStaples(decks, { threshold: 1, tier1Size: 1 });
    expect(staples[0].tier1Count).toBe(1);
  });
});

describe("computeTechPieces", () => {
  const profiles: ArchetypeProfile[] = [
    { archetype: "Dragapult", signatureCards: [{ name: "Dragapult ex" }] },
    { archetype: "Charizard", signatureCards: [{ name: "Charizard ex" }] },
  ];

  it("finds low-copy non-signature cards", () => {
    const decks: Decklist[] = [];
    for (let i = 0; i < 5; i++) {
      decks.push(deck("Dragapult", [
        { count: 4, name: "Dragapult ex" }, // signature — excluded
        { count: 1, name: "Iron Bundle" }, // tech
      ]));
    }
    for (let i = 0; i < 5; i++) {
      decks.push(deck("Charizard", [
        { count: 3, name: "Charizard ex" }, // signature — excluded
        { count: 1, name: "Iron Bundle" }, // tech in second archetype
      ]));
    }

    const tech = computeTechPieces(decks, profiles, {
      maxCopies: 2,
      minCopies: 1,
      minInclusion: 0.5,
    });
    expect(tech).toHaveLength(1);
    expect(tech[0].cardName).toBe("Iron Bundle");
    expect(tech[0].crossArchetypeCount).toBe(2);
  });

  it("excludes cards with copies outside the min/max window", () => {
    const decks: Decklist[] = [];
    for (let i = 0; i < 5; i++) {
      decks.push(deck("Dragapult", [{ count: 4, name: "Ultra Ball" }]));
    }
    const tech = computeTechPieces(decks, profiles, {
      maxCopies: 2,
      minCopies: 1,
      minInclusion: 0.5,
    });
    expect(tech).toHaveLength(0);
  });

  it("sorts by cross-archetype count then avg inclusion", () => {
    const decks: Decklist[] = [];
    for (let i = 0; i < 4; i++) {
      decks.push(deck("Dragapult", [
        { count: 1, name: "Tech A" }, // 100% inclusion, single archetype
        { count: 1, name: "Tech B" }, // 100% inclusion, appears in both
      ]));
    }
    for (let i = 0; i < 4; i++) {
      decks.push(deck("Charizard", [{ count: 1, name: "Tech B" }]));
    }
    const tech = computeTechPieces(decks, profiles, {
      maxCopies: 2,
      minCopies: 1,
      minInclusion: 0.5,
    });
    expect(tech.map((t) => t.cardName)).toEqual(["Tech B", "Tech A"]);
  });
});

describe("renderReport", () => {
  it("renders markdown with all sections", () => {
    const md = renderReport({
      archetypes: [{ archetype: "Dragapult", count: 40, topPlacements: [1, 3, 5] }],
      generatedAt: "2026-07-04",
      latestIngest: "2026-07-04T08:00:00Z",
      profiles: [],
      since: 90,
      staples: [{ cardName: "Ultra Ball", category: "trainer", presenceRate: 0.95, tier1Count: 38 }],
      techPieces: [
        {
          cardName: "Iron Bundle",
          crossArchetypeCount: 3,
          perArchetype: [{ archetype: "Dragapult", inclusion: 0.7 }],
        },
      ],
      totalDecklists: 100,
      tournamentCount: 5,
    });
    expect(md).toContain("# Meta Katas");
    expect(md).toContain("Dragapult");
    expect(md).toContain("Ultra Ball");
    expect(md).toContain("Iron Bundle");
    expect(md).toContain("95.0%");
    expect(md).toContain("## Suggested Authoring Priority");
  });
});

// ---------------------------------------------------------------------------
// Cohort filters + card-inclusion
// ---------------------------------------------------------------------------

import {
  computeCardInclusion,
  filterByRequiredPokemon,
  filterByVariant,
  summarizeVariants,
} from "./meta-analysis.js";

function pokemonDeck(
  archetype: string,
  pokemon: string[],
  trainers: { count?: number; name: string }[] = [],
  opts: { placement?: number; tournamentName?: string; variantName?: string } = {},
): Decklist {
  return {
    archetype,
    cards: [
      ...pokemon.map((name) => ({ category: "pokemon" as const, count: 1, name })),
      ...trainers.map((t) => ({ category: "trainer" as const, count: t.count ?? 1, name: t.name })),
    ],
    placement: opts.placement ?? null,
    tournamentName: opts.tournamentName,
    variantName: opts.variantName ?? archetype,
  };
}

describe("filterByRequiredPokemon", () => {
  it("returns all decks when required list is empty", () => {
    const decks = [pokemonDeck("Dragapult", ["Dragapult ex", "Dusknoir"])];
    expect(filterByRequiredPokemon(decks, [])).toEqual(decks);
  });

  it("AND-filters: all named Pokémon must be present (case-insensitive)", () => {
    const decks = [
      pokemonDeck("Dragapult", ["Dragapult ex", "Dusknoir", "Duskull"]),
      pokemonDeck("Dragapult", ["Dragapult ex", "Fezandipiti ex"]),
      pokemonDeck("Dragapult", ["Dragapult ex", "Dusknoir"]),
    ];
    const filtered = filterByRequiredPokemon(decks, ["Dragapult", "dusknoir"]);
    expect(filtered).toHaveLength(2);
    expect(filtered.every((d) => d.cards.some((c) => c.name === "Dusknoir"))).toBe(true);
  });

  it("uses substring match — 'Ogerpon' matches 'Wellspring Mask Ogerpon ex'", () => {
    const decks = [
      pokemonDeck("Box", ["Wellspring Mask Ogerpon ex", "Fezandipiti ex"]),
      pokemonDeck("Box", ["Latias ex", "Fezandipiti ex"]),
    ];
    expect(filterByRequiredPokemon(decks, ["Ogerpon"])).toHaveLength(1);
  });
});

describe("filterByVariant", () => {
  it("matches exact variantName case-insensitively; falls back to archetype", () => {
    const decks = [
      pokemonDeck("Dragapult", [], [], { variantName: "Dragapult Dusknoir" }),
      pokemonDeck("Dragapult", [], [], { variantName: "Dragapult" }),
      pokemonDeck("Dragapult", [], [], { variantName: "Dragapult Blaziken" }),
    ];
    expect(filterByVariant(decks, "dragapult dusknoir")).toHaveLength(1);
    expect(filterByVariant(decks, "Dragapult")).toHaveLength(1);
  });
});

describe("computeCardInclusion", () => {
  it("counts includers, computes both averages, sorts by best placement", () => {
    const decks = [
      pokemonDeck("Dragapult", ["Dragapult ex"], [{ count: 2, name: "Rare Candy" }], { placement: 3, tournamentName: "Regional A" }),
      pokemonDeck("Dragapult", ["Dragapult ex"], [{ count: 1, name: "Rare Candy" }], { placement: 15, tournamentName: "Regional B" }),
      pokemonDeck("Dragapult", ["Dragapult ex"], [{ count: 4, name: "Buddy-Buddy Poffin" }], { placement: 8, tournamentName: "Regional C" }),
    ];
    const result = computeCardInclusion(decks, "Rare Candy");
    expect(result.totalLists).toBe(3);
    expect(result.listsIncluding).toBe(2);
    expect(result.avgCopiesAll).toBeCloseTo(3 / 3, 5);
    expect(result.avgCopiesUsers).toBeCloseTo(1.5, 5);
    // Sorted best placement first
    expect(result.includers[0]).toMatchObject({ copies: 2, placement: 3, tournamentName: "Regional A" });
    expect(result.includers[1]).toMatchObject({ copies: 1, placement: 15 });
  });

  it("does not match substrings — 'Rare Candy' won't match 'Rare Candy Machine'", () => {
    const decks = [
      pokemonDeck("Dragapult", ["Dragapult ex"], [{ count: 4, name: "Rare Candy Machine" }]),
    ];
    const result = computeCardInclusion(decks, "Rare Candy");
    expect(result.listsIncluding).toBe(0);
  });

  it("handles empty cohort without dividing by zero", () => {
    const result = computeCardInclusion([], "Rare Candy");
    expect(result).toMatchObject({ avgCopiesAll: 0, avgCopiesUsers: 0, listsIncluding: 0, totalLists: 0 });
  });
});

describe("summarizeVariants", () => {
  it("enumerates variants with counts and best placements, sorted by count desc", () => {
    const decks = [
      pokemonDeck("Dragapult", [], [], { placement: 5, variantName: "Dragapult Dusknoir" }),
      pokemonDeck("Dragapult", [], [], { placement: 3, variantName: "Dragapult Dusknoir" }),
      pokemonDeck("Dragapult", [], [], { placement: 10, variantName: "Dragapult" }),
    ];
    const summary = summarizeVariants(decks);
    expect(summary[0]).toMatchObject({ bestPlacement: 3, count: 2, variantName: "Dragapult Dusknoir" });
    expect(summary[1]).toMatchObject({ bestPlacement: 10, count: 1, variantName: "Dragapult" });
  });
});
