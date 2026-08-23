/**
 * Seed the `card_functions` collection with hand-classified ground truth.
 *
 * Resolves each card name to its latest Standard docId via CardSearch, then
 * writes entries with `classifiedBy: "seed"`. The primary flag is applied to
 * the highest-strength entry.
 *
 * Run: pnpm tsx scripts/seed-card-functions.ts [--dry-run]
 */
import type { CardFunctionEntry } from "@pokedojo/types";

import {
  CardSearch,
  CardSearchLive,
  type CardSearchResult,
  getDb,
} from "@pokedojo/db";
import { tokenize } from "@pokedojo/logic";
import { Effect, Layer } from "effect";

type SeedEntry = Omit<CardFunctionEntry, "primary">;

const SEED: readonly { entries: readonly SeedEntry[]; name: string; }[] = [
  {
    entries: [
      {
        confidence: 1,
        function: "accel",
        scope: "generic",
        source: "supporter",
        strength: 0.9,
        target: "energy",
      },
    ],
    name: "Crispin",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "tutor",
        scope: null,
        source: "ability",
        strength: 0.85,
        target: "supporter",
      },
    ],
    name: "Meowth ex",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "tutor",
        scope: null,
        source: "item",
        strength: 0.9,
        target: "trainer",
      },
    ],
    name: "Secret Box",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "accel",
        scope: "generic",
        source: "item",
        strength: 0.9,
        target: "energy",
      },
    ],
    name: "Dark Patch",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "accel",
        scope: "generic",
        source: "item",
        strength: 0.85,
        target: "energy",
      },
    ],
    name: "Glass Trumpet",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "recover",
        scope: "to-hand",
        source: "item",
        strength: 0.7,
        target: "pokemon",
      },
      {
        confidence: 1,
        function: "recover",
        scope: "to-hand",
        source: "item",
        strength: 0.6,
        target: "energy",
      },
    ],
    name: "Night Stretcher",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "heal",
        scope: "active",
        source: "item",
        strength: 0.9,
        target: "damage",
      },
    ],
    name: "Jumbo Ice Cream",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "gust",
        scope: "bench",
        source: "supporter",
        strength: 0.95,
        target: "opponent-pokemon",
      },
    ],
    name: "Boss's Orders",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "gust",
        scope: "bench",
        source: "item",
        strength: 0.85,
        target: "opponent-pokemon",
      },
    ],
    name: "Counter Catcher",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "pivot",
        scope: "active",
        source: "item",
        strength: 0.9,
        target: "own-pokemon",
      },
    ],
    name: "Switch",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "pivot",
        scope: "active",
        source: "ability",
        strength: 0.85,
        target: "own-pokemon",
      },
    ],
    name: "Latias ex",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "lock",
        scope: null,
        source: "attack",
        strength: 0.8,
        target: "item",
      },
    ],
    name: "Budew",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "hand-disrupt",
        scope: "reset",
        source: "supporter",
        strength: 0.9,
        target: "opponent-hand",
      },
    ],
    name: "Iono",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "hand-disrupt",
        scope: "shuffle",
        source: "supporter",
        strength: 0.85,
        target: "opponent-hand",
      },
    ],
    name: "Judge",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "energy-deny",
        scope: "discard",
        source: "item",
        strength: 0.85,
        target: "opponent-energy",
      },
    ],
    name: "Enhanced Hammer",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "mill",
        scope: "discard",
        source: "supporter",
        strength: 0.8,
        target: "opponent-deck",
      },
    ],
    name: "Xerosic's Machinations",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "spread",
        scope: "counters",
        source: "attack",
        strength: 0.9,
        target: "bench",
      },
    ],
    name: "Dragapult ex",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "protect",
        scope: "bench",
        source: "ability",
        strength: 0.85,
        target: "bench",
      },
    ],
    name: "Manaphy",
  },
  {
    entries: [
      {
        confidence: 1,
        function: "ramp",
        scope: null,
        source: "ability",
        strength: 0.8,
        target: "energy-provide",
      },
    ],
    name: "Meganium",
  },
];

function applyPrimary(
  entries: readonly SeedEntry[],
): readonly CardFunctionEntry[] {
  let best = 0;
  for (let i = 1; i < entries.length; i++) {
    if ((entries[i]?.strength ?? 0) > (entries[best]?.strength ?? 0)) best = i;
  }
  return entries.map((e, i) => ({ ...e, primary: i === best }));
}

function latestStandard(
  matches: readonly CardSearchResult[],
): CardSearchResult | null {
  const std = matches.filter(
    (m) => m.regulationMark !== null && m.regulationMark >= "H",
  );
  if (std.length === 0) return matches[0] ?? null;
  let best: CardSearchResult | null = null;
  for (const cur of std) {
    if (
      best === null ||
      (cur.regulationMark ?? "") > (best.regulationMark ?? "")
    ) {
      best = cur;
    }
  }
  return best;
}

const dryRun = process.argv.includes("--dry-run");
const db = getDb();

const program = Effect.gen(function* () {
  const search = yield* CardSearch;

  for (const item of SEED) {
    const matches = yield* search.searchByTokens(tokenize(item.name), {
      limit: 200,
    });
    const exact = matches.filter(
      (m) => m.name.toLowerCase() === item.name.toLowerCase(),
    );
    const card = latestStandard(exact.length > 0 ? exact : matches);

    if (card === null) {
      console.error(`Skipping "${item.name}": no card found`);
      continue;
    }

    const entries = applyPrimary(item.entries);
    const doc = {
      cardId: card.docId,
      classifiedAt: new Date().toISOString(),
      classifiedBy: "seed",
      entries,
      functions: [...new Set(entries.map((e) => e.function))],
    };

    if (dryRun) {
      console.log(
        `[dry-run] ${item.name} → ${card.docId} (${entries.length} entries)`,
      );
      continue;
    }

    yield* Effect.tryPromise({
      catch: (e) =>
        new Error(
          `Write failed for ${card.docId}: ${e instanceof Error ? e.message : String(e)}`,
        ),
      try: () => db.collection("card_functions").doc(card.docId).set(doc),
    });
    console.log(`Seeded ${item.name} → ${card.docId}`);
  }
});

program.pipe(
  Effect.provide(Layer.mergeAll(CardSearchLive)),
  Effect.catchAll((err) =>
    Effect.sync(() => {
      console.error(String(err));
      process.exitCode = 1;
    }),
  ),
  Effect.runPromise,
);
