/**
 * Seed the `card_functions` collection with hand-classified ground truth.
 *
 * Resolves each card name to its latest Standard docId via CardSearch, then
 * writes entries with `classifiedBy: "seed"`. The primary flag is applied to
 * the highest-strength entry.
 *
 * Run: pnpm tsx scripts/seed-card-functions.ts [--dry-run]
 */
/* eslint-disable no-console */
import type { CardFunctionEntry } from "@pokedojo/types";

import {
  CardSearch,
  CardSearchLive,
  getDb,
  type CardSearchResult,
} from "@pokedojo/db";
import { tokenize } from "@pokedojo/logic";

import { Effect, Layer } from "effect";

type SeedEntry = Omit<CardFunctionEntry, "primary">;

const SEED: readonly { name: string; entries: readonly SeedEntry[] }[] = [
  {
    name: "Crispin",
    entries: [
      {
        function: "accel",
        target: "energy",
        source: "supporter",
        scope: "generic",
        strength: 0.9,
        confidence: 1,
      },
    ],
  },
  {
    name: "Meowth ex",
    entries: [
      {
        function: "tutor",
        target: "supporter",
        source: "ability",
        scope: null,
        strength: 0.85,
        confidence: 1,
      },
    ],
  },
  {
    name: "Secret Box",
    entries: [
      {
        function: "tutor",
        target: "trainer",
        source: "item",
        scope: null,
        strength: 0.9,
        confidence: 1,
      },
    ],
  },
  {
    name: "Dark Patch",
    entries: [
      {
        function: "accel",
        target: "energy",
        source: "item",
        scope: "generic",
        strength: 0.9,
        confidence: 1,
      },
    ],
  },
  {
    name: "Glass Trumpet",
    entries: [
      {
        function: "accel",
        target: "energy",
        source: "item",
        scope: "generic",
        strength: 0.85,
        confidence: 1,
      },
    ],
  },
  {
    name: "Night Stretcher",
    entries: [
      {
        function: "recover",
        target: "pokemon",
        source: "item",
        scope: "to-hand",
        strength: 0.7,
        confidence: 1,
      },
      {
        function: "recover",
        target: "energy",
        source: "item",
        scope: "to-hand",
        strength: 0.6,
        confidence: 1,
      },
    ],
  },
  {
    name: "Jumbo Ice Cream",
    entries: [
      {
        function: "heal",
        target: "damage",
        source: "item",
        scope: "active",
        strength: 0.9,
        confidence: 1,
      },
    ],
  },
  {
    name: "Boss's Orders",
    entries: [
      {
        function: "gust",
        target: "opponent-pokemon",
        source: "supporter",
        scope: "bench",
        strength: 0.95,
        confidence: 1,
      },
    ],
  },
  {
    name: "Counter Catcher",
    entries: [
      {
        function: "gust",
        target: "opponent-pokemon",
        source: "item",
        scope: "bench",
        strength: 0.85,
        confidence: 1,
      },
    ],
  },
  {
    name: "Switch",
    entries: [
      {
        function: "pivot",
        target: "own-pokemon",
        source: "item",
        scope: "active",
        strength: 0.9,
        confidence: 1,
      },
    ],
  },
  {
    name: "Latias ex",
    entries: [
      {
        function: "pivot",
        target: "own-pokemon",
        source: "ability",
        scope: "active",
        strength: 0.85,
        confidence: 1,
      },
    ],
  },
  {
    name: "Budew",
    entries: [
      {
        function: "lock",
        target: "item",
        source: "attack",
        scope: null,
        strength: 0.8,
        confidence: 1,
      },
    ],
  },
  {
    name: "Iono",
    entries: [
      {
        function: "hand-disrupt",
        target: "opponent-hand",
        source: "supporter",
        scope: "reset",
        strength: 0.9,
        confidence: 1,
      },
    ],
  },
  {
    name: "Judge",
    entries: [
      {
        function: "hand-disrupt",
        target: "opponent-hand",
        source: "supporter",
        scope: "shuffle",
        strength: 0.85,
        confidence: 1,
      },
    ],
  },
  {
    name: "Enhanced Hammer",
    entries: [
      {
        function: "energy-deny",
        target: "opponent-energy",
        source: "item",
        scope: "discard",
        strength: 0.85,
        confidence: 1,
      },
    ],
  },
  {
    name: "Xerosic's Machinations",
    entries: [
      {
        function: "mill",
        target: "opponent-deck",
        source: "supporter",
        scope: "discard",
        strength: 0.8,
        confidence: 1,
      },
    ],
  },
  {
    name: "Dragapult ex",
    entries: [
      {
        function: "spread",
        target: "bench",
        source: "attack",
        scope: "counters",
        strength: 0.9,
        confidence: 1,
      },
    ],
  },
  {
    name: "Manaphy",
    entries: [
      {
        function: "protect",
        target: "bench",
        source: "ability",
        scope: "bench",
        strength: 0.85,
        confidence: 1,
      },
    ],
  },
  {
    name: "Meganium",
    entries: [
      {
        function: "ramp",
        target: "energy-provide",
        source: "ability",
        scope: null,
        strength: 0.8,
        confidence: 1,
      },
    ],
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
      entries,
      functions: [...new Set(entries.map((e) => e.function))],
      classifiedAt: new Date().toISOString(),
      classifiedBy: "seed",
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
