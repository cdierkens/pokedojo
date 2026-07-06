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
