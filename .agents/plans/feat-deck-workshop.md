# Deck Workshop — Implementation Plan

> **Spec:** `docs/specs/2026-07-06-deck-workshop.md`
> **Branch:** `feat/deck-workshop`
> **Status:** Pass 1 approved. Pass 2 in progress — filled in per batch.

## Task Status

| # | Task | Status |
|---|------|--------|
| 1 | Writing decode tests for GameLogEntry schema (RED) | Pending |
| 2 | Adding GameLogEntry schema (GREEN) | Pending |
| 3 | Adding parseGameLog module skeleton + sample fixture test (RED) | Pending |
| 4 | Implementing line tokenizer + turn-boundary detector | Pending |
| 5 | Parsing setup section | Pending |
| 6 | Parsing basic plays | Pending |
| 7 | Parsing state transitions | Pending |
| 8 | Parsing draws | Pending |
| 9 | Parsing combat | Pending |
| 10 | Parsing prize + hand-add | Pending |
| 11 | Parsing deck manipulation | Pending |
| 12 | Parsing discards + effect activations | Pending |
| 13 | Parsing menu choices + game end + UNPARSED fallback | Pending |
| 14 | Wiring parsers into dispatch + integration assertion | Pending |
| 15 | Adding summary derivation | Pending |
| 16 | Installing idb-keyval | Pending |
| 17 | Adding Deck + Game domain types | Pending |
| 18 | Adding WorkspaceStore service interface | Pending |
| 19 | Adding IndexedDB WorkspaceStore Layer | Pending |
| 20 | Adding /toolbelt/workshop index route | Pending |
| 21 | Adding /toolbelt/workshop/$deckId route | Pending |
| 22 | Adding /toolbelt/workshop/$deckId/$gameId route | Pending |
| 23 | Adding Workshop card to Toolbelt index | Pending |
| 24 | Adding export/import buttons | Pending |
| 25 | Adding Playwright E2E smoke test | Pending |

---

## Batch A — Types layer (Tasks 1–2)

### Task 1: Writing decode tests for GameLogEntry schema (RED)

**Files:** `packages/types/src/game-log.test.ts` (new)

**Full contents:**

```ts
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import {
  GAME_LOG_ENTRY_KINDS,
  GameLogEntrySchema,
} from "./game-log.js";

// Every entry has: kind, player, turnNumber, meta
// One fixture per kind, covering setup (turn 0) and mid-game (turn N).

const fixtures: ReadonlyArray<{ kind: string; input: unknown }> = [
  {
    kind: "COIN_FLIP",
    input: {
      kind: "COIN_FLIP",
      player: "opponent",
      turnNumber: 0,
      meta: { result: "tails", reason: "opening" },
    },
  },
  {
    kind: "TURN_ORDER_CHOICE",
    input: {
      kind: "TURN_ORDER_CHOICE",
      player: "self",
      turnNumber: 0,
      meta: { goesFirst: true },
    },
  },
  {
    kind: "OPENING_HAND_DRAW",
    input: {
      kind: "OPENING_HAND_DRAW",
      player: "self",
      turnNumber: 0,
      meta: { count: 7, revealed: ["Ultra Ball", "Slowpoke"] },
    },
  },
  {
    kind: "TURN_START",
    input: { kind: "TURN_START", player: "self", turnNumber: 1, meta: {} },
  },
  {
    kind: "TURN_END",
    input: { kind: "TURN_END", player: "self", turnNumber: 1, meta: {} },
  },
  {
    kind: "DRAW_FOR_TURN",
    input: {
      kind: "DRAW_FOR_TURN",
      player: "self",
      turnNumber: 2,
      meta: { count: 1, revealed: ["Basic Psychic Energy"] },
    },
  },
  {
    kind: "DRAW_EFFECT",
    input: {
      kind: "DRAW_EFFECT",
      player: "self",
      turnNumber: 1,
      meta: {
        count: 2,
        revealed: ["Latias ex", "Smoochum"],
        source: "Telepathic Psychic Energy",
      },
    },
  },
  {
    kind: "PLAY_POKEMON",
    input: {
      kind: "PLAY_POKEMON",
      player: "opponent",
      turnNumber: 0,
      meta: { cardName: "Celebi", position: "active" },
    },
  },
  {
    kind: "PLAY_ITEM",
    input: {
      kind: "PLAY_ITEM",
      player: "self",
      turnNumber: 3,
      meta: { cardName: "Ultra Ball" },
    },
  },
  {
    kind: "PLAY_SUPPORTER",
    input: {
      kind: "PLAY_SUPPORTER",
      player: "self",
      turnNumber: 3,
      meta: { cardName: "Ciphermaniac's Codebreaking" },
    },
  },
  {
    kind: "PLAY_STADIUM",
    input: {
      kind: "PLAY_STADIUM",
      player: "self",
      turnNumber: 5,
      meta: { cardName: "Academy at Night" },
    },
  },
  {
    kind: "PLAY_TOOL",
    input: {
      kind: "PLAY_TOOL",
      player: "self",
      turnNumber: 5,
      meta: { cardName: "Lucky Helmet", targetName: "Slowpoke" },
    },
  },
  {
    kind: "ATTACH_ENERGY",
    input: {
      kind: "ATTACH_ENERGY",
      player: "self",
      turnNumber: 1,
      meta: {
        energyName: "Telepathic Psychic Energy",
        targetName: "Slowpoke",
        position: "bench",
      },
    },
  },
  {
    kind: "EVOLVE",
    input: {
      kind: "EVOLVE",
      player: "self",
      turnNumber: 2,
      meta: { fromName: "Slowpoke", toName: "Slowking", position: "bench" },
    },
  },
  {
    kind: "RETREAT",
    input: {
      kind: "RETREAT",
      player: "self",
      turnNumber: 1,
      meta: { fromName: "Mega Kangaskhan ex" },
    },
  },
  {
    kind: "PROMOTE",
    input: {
      kind: "PROMOTE",
      player: "self",
      turnNumber: 1,
      meta: { toName: "Smoochum" },
    },
  },
  {
    kind: "ATTACK",
    input: {
      kind: "ATTACK",
      player: "self",
      turnNumber: 2,
      meta: {
        attackName: "Seek Inspiration",
        targetName: "Celebi",
        damage: 110,
        breakdown: [],
      },
    },
  },
  {
    kind: "USE_ABILITY",
    input: {
      kind: "USE_ABILITY",
      player: "self",
      turnNumber: 4,
      meta: { abilityName: "Flip the Script", cardName: "Fezandipiti ex" },
    },
  },
  {
    kind: "DAMAGE",
    input: {
      kind: "DAMAGE",
      player: "opponent",
      turnNumber: 2,
      meta: { targetName: "Weedle", amount: 110 },
    },
  },
  {
    kind: "KNOCK_OUT",
    input: {
      kind: "KNOCK_OUT",
      player: "opponent",
      turnNumber: 2,
      meta: { targetName: "Celebi" },
    },
  },
  {
    kind: "TAKE_PRIZE",
    input: {
      kind: "TAKE_PRIZE",
      player: "self",
      turnNumber: 2,
      meta: { count: 3 },
    },
  },
  {
    kind: "ADD_TO_HAND",
    input: {
      kind: "ADD_TO_HAND",
      player: "self",
      turnNumber: 2,
      meta: { cardName: "Academy at Night", source: "prize" },
    },
  },
  {
    kind: "SHUFFLE",
    input: { kind: "SHUFFLE", player: "self", turnNumber: 3, meta: {} },
  },
  {
    kind: "PUT_ON_TOP",
    input: {
      kind: "PUT_ON_TOP",
      player: "self",
      turnNumber: 7,
      meta: { cardName: "Kyurem", source: "Academy at Night" },
    },
  },
  {
    kind: "PUT_ON_BOTTOM",
    input: {
      kind: "PUT_ON_BOTTOM",
      player: "self",
      turnNumber: 4,
      meta: { count: 8, source: "Special Red Card" },
    },
  },
  {
    kind: "RECOVER_TO_HAND",
    input: {
      kind: "RECOVER_TO_HAND",
      player: "self",
      turnNumber: 7,
      meta: {
        cardNames: ["Metagross", "Slowpoke", "Slowking"],
        source: "Lana's Aid",
      },
    },
  },
  {
    kind: "DISCARD_FROM_HAND",
    input: {
      kind: "DISCARD_FROM_HAND",
      player: "self",
      turnNumber: 5,
      meta: { cardNames: ["Metagross"], source: "Ultra Ball" },
    },
  },
  {
    kind: "DISCARD_FROM_POKEMON",
    input: {
      kind: "DISCARD_FROM_POKEMON",
      player: "self",
      turnNumber: 6,
      meta: {
        cardNames: ["Basic Psychic Energy", "Basic Psychic Energy"],
        fromName: "Slowking",
        source: "knock-out",
      },
    },
  },
  {
    kind: "ITEM_ACTIVATED",
    input: {
      kind: "ITEM_ACTIVATED",
      player: "self",
      turnNumber: 1,
      meta: { cardName: "Telepathic Psychic Energy" },
    },
  },
  {
    kind: "TOOL_ACTIVATED",
    input: {
      kind: "TOOL_ACTIVATED",
      player: "self",
      turnNumber: 6,
      meta: { cardName: "Lucky Helmet", targetName: "Slowking" },
    },
  },
  {
    kind: "MENU_CHOICE",
    input: {
      kind: "MENU_CHOICE",
      player: "self",
      turnNumber: 2,
      meta: { choice: "Trifrost", context: "Seek Inspiration" },
    },
  },
  {
    kind: "WIN",
    input: { kind: "WIN", player: "self", turnNumber: 7, meta: {} },
  },
  {
    kind: "LOSE",
    input: { kind: "LOSE", player: "self", turnNumber: 7, meta: {} },
  },
  {
    kind: "UNPARSED",
    input: {
      kind: "UNPARSED",
      player: "self",
      turnNumber: 3,
      meta: { raw: "cdierkens did something weird." },
    },
  },
];

describe("GameLogEntrySchema", () => {
  it.each(fixtures)("decodes $kind", ({ input }) => {
    const decoded = Effect.runSync(Schema.decodeUnknown(GameLogEntrySchema)(input));
    expect(decoded.kind).toBe((input as { kind: string }).kind);
  });

  it("rejects unknown kind", () => {
    const invalid = { kind: "TELEPORT", player: "self", turnNumber: 1, meta: {} };
    const result = Schema.decodeUnknownEither(GameLogEntrySchema)(invalid);
    expect(result._tag).toBe("Left");
  });

  it("rejects invalid player literal", () => {
    const invalid = {
      kind: "TURN_START",
      player: "third",
      turnNumber: 1,
      meta: {},
    };
    const result = Schema.decodeUnknownEither(GameLogEntrySchema)(invalid);
    expect(result._tag).toBe("Left");
  });

  it("has one fixture per kind constant", () => {
    const fixtureKinds = new Set(fixtures.map((f) => f.kind));
    for (const kind of GAME_LOG_ENTRY_KINDS) {
      expect(fixtureKinds.has(kind)).toBe(true);
    }
    expect(fixtureKinds.size).toBe(GAME_LOG_ENTRY_KINDS.length);
  });
});
```

### Verify RED:
```bash
pnpm --filter @pokedojo/types test -- game-log
# Expected: FAIL — module './game-log.js' not found
```

### No commit — RED test only, committed together with Task 2 GREEN.

---

### Task 2: Adding GameLogEntry schema (GREEN)

**Files:**
- `packages/types/src/game-log.ts` (new)
- `packages/types/src/index.ts` (edit — add export)

#### Edit 2.1: Create schema file

**File:** `packages/types/src/game-log.ts` (new file, full contents):

```ts
import { Schema as S } from "effect";

// ---------------------------------------------------------------------------
// Shared fragments
// ---------------------------------------------------------------------------

const Player = S.Literal("self", "opponent");
const Position = S.Literal("active", "bench");

const EntryBase = S.Struct({
  player: Player,
  turnNumber: S.Number,
});

const empty = S.Struct({});

// ---------------------------------------------------------------------------
// Setup entries (turnNumber = 0)
// ---------------------------------------------------------------------------

const CoinFlip = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("COIN_FLIP"),
    meta: S.Struct({
      result: S.Literal("heads", "tails"),
      reason: S.String,
    }),
  }),
);

const TurnOrderChoice = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("TURN_ORDER_CHOICE"),
    meta: S.Struct({ goesFirst: S.Boolean }),
  }),
);

const OpeningHandDraw = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("OPENING_HAND_DRAW"),
    meta: S.Struct({
      count: S.Number,
      revealed: S.Array(S.String),
    }),
  }),
);

// ---------------------------------------------------------------------------
// Turn markers
// ---------------------------------------------------------------------------

const TurnStart = S.extend(
  EntryBase,
  S.Struct({ kind: S.Literal("TURN_START"), meta: empty }),
);

const TurnEnd = S.extend(
  EntryBase,
  S.Struct({ kind: S.Literal("TURN_END"), meta: empty }),
);

// ---------------------------------------------------------------------------
// Draws
// ---------------------------------------------------------------------------

const DrawForTurn = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("DRAW_FOR_TURN"),
    meta: S.Struct({
      count: S.Number,
      revealed: S.Array(S.String),
    }),
  }),
);

const DrawEffect = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("DRAW_EFFECT"),
    meta: S.Struct({
      count: S.Number,
      revealed: S.Array(S.String),
      source: S.String,
    }),
  }),
);

// ---------------------------------------------------------------------------
// Plays
// ---------------------------------------------------------------------------

const PlayPokemon = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("PLAY_POKEMON"),
    meta: S.Struct({ cardName: S.String, position: Position }),
  }),
);

const PlayItem = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("PLAY_ITEM"),
    meta: S.Struct({ cardName: S.String }),
  }),
);

const PlaySupporter = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("PLAY_SUPPORTER"),
    meta: S.Struct({ cardName: S.String }),
  }),
);

const PlayStadium = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("PLAY_STADIUM"),
    meta: S.Struct({ cardName: S.String }),
  }),
);

const PlayTool = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("PLAY_TOOL"),
    meta: S.Struct({ cardName: S.String, targetName: S.String }),
  }),
);

const AttachEnergy = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("ATTACH_ENERGY"),
    meta: S.Struct({
      energyName: S.String,
      targetName: S.String,
      position: Position,
    }),
  }),
);

// ---------------------------------------------------------------------------
// State transitions
// ---------------------------------------------------------------------------

const Evolve = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("EVOLVE"),
    meta: S.Struct({
      fromName: S.String,
      toName: S.String,
      position: Position,
    }),
  }),
);

const Retreat = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("RETREAT"),
    meta: S.Struct({ fromName: S.String }),
  }),
);

const Promote = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("PROMOTE"),
    meta: S.Struct({ toName: S.String }),
  }),
);

// ---------------------------------------------------------------------------
// Combat
// ---------------------------------------------------------------------------

const DamageBreakdownItem = S.Struct({
  label: S.String,
  amount: S.Number,
});

const Attack = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("ATTACK"),
    meta: S.Struct({
      attackName: S.String,
      targetName: S.String,
      damage: S.Number,
      breakdown: S.Array(DamageBreakdownItem),
    }),
  }),
);

const UseAbility = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("USE_ABILITY"),
    meta: S.Struct({
      abilityName: S.String,
      cardName: S.String,
    }),
  }),
);

const Damage = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("DAMAGE"),
    meta: S.Struct({
      targetName: S.String,
      amount: S.Number,
    }),
  }),
);

const KnockOut = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("KNOCK_OUT"),
    meta: S.Struct({ targetName: S.String }),
  }),
);

// ---------------------------------------------------------------------------
// Prizes + hand adds
// ---------------------------------------------------------------------------

const TakePrize = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("TAKE_PRIZE"),
    meta: S.Struct({ count: S.Number }),
  }),
);

const AddToHand = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("ADD_TO_HAND"),
    meta: S.Struct({
      cardName: S.String,
      source: S.String,
    }),
  }),
);

// ---------------------------------------------------------------------------
// Deck manipulation
// ---------------------------------------------------------------------------

const Shuffle = S.extend(
  EntryBase,
  S.Struct({ kind: S.Literal("SHUFFLE"), meta: empty }),
);

const PutOnTop = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("PUT_ON_TOP"),
    meta: S.Struct({ cardName: S.String, source: S.String }),
  }),
);

const PutOnBottom = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("PUT_ON_BOTTOM"),
    meta: S.Struct({ count: S.Number, source: S.String }),
  }),
);

const RecoverToHand = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("RECOVER_TO_HAND"),
    meta: S.Struct({
      cardNames: S.Array(S.String),
      source: S.String,
    }),
  }),
);

// ---------------------------------------------------------------------------
// Discards
// ---------------------------------------------------------------------------

const DiscardFromHand = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("DISCARD_FROM_HAND"),
    meta: S.Struct({
      cardNames: S.Array(S.String),
      source: S.String,
    }),
  }),
);

const DiscardFromPokemon = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("DISCARD_FROM_POKEMON"),
    meta: S.Struct({
      cardNames: S.Array(S.String),
      fromName: S.String,
      source: S.String,
    }),
  }),
);

// ---------------------------------------------------------------------------
// Effect activations
// ---------------------------------------------------------------------------

const ItemActivated = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("ITEM_ACTIVATED"),
    meta: S.Struct({ cardName: S.String }),
  }),
);

const ToolActivated = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("TOOL_ACTIVATED"),
    meta: S.Struct({ cardName: S.String, targetName: S.String }),
  }),
);

// ---------------------------------------------------------------------------
// Menu choices + game end + fallback
// ---------------------------------------------------------------------------

const MenuChoice = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("MENU_CHOICE"),
    meta: S.Struct({
      choice: S.String,
      context: S.String,
    }),
  }),
);

const Win = S.extend(
  EntryBase,
  S.Struct({ kind: S.Literal("WIN"), meta: empty }),
);

const Lose = S.extend(
  EntryBase,
  S.Struct({ kind: S.Literal("LOSE"), meta: empty }),
);

const Unparsed = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("UNPARSED"),
    meta: S.Struct({ raw: S.String }),
  }),
);

// ---------------------------------------------------------------------------
// Union
// ---------------------------------------------------------------------------

export const GameLogEntrySchema = S.Union(
  CoinFlip,
  TurnOrderChoice,
  OpeningHandDraw,
  TurnStart,
  TurnEnd,
  DrawForTurn,
  DrawEffect,
  PlayPokemon,
  PlayItem,
  PlaySupporter,
  PlayStadium,
  PlayTool,
  AttachEnergy,
  Evolve,
  Retreat,
  Promote,
  Attack,
  UseAbility,
  Damage,
  KnockOut,
  TakePrize,
  AddToHand,
  Shuffle,
  PutOnTop,
  PutOnBottom,
  RecoverToHand,
  DiscardFromHand,
  DiscardFromPokemon,
  ItemActivated,
  ToolActivated,
  MenuChoice,
  Win,
  Lose,
  Unparsed,
);

export type GameLogEntry = S.Schema.Type<typeof GameLogEntrySchema>;

// ---------------------------------------------------------------------------
// Kind constants — kept in sync with the union above
// ---------------------------------------------------------------------------

export const GAME_LOG_ENTRY_KINDS = [
  "COIN_FLIP",
  "TURN_ORDER_CHOICE",
  "OPENING_HAND_DRAW",
  "TURN_START",
  "TURN_END",
  "DRAW_FOR_TURN",
  "DRAW_EFFECT",
  "PLAY_POKEMON",
  "PLAY_ITEM",
  "PLAY_SUPPORTER",
  "PLAY_STADIUM",
  "PLAY_TOOL",
  "ATTACH_ENERGY",
  "EVOLVE",
  "RETREAT",
  "PROMOTE",
  "ATTACK",
  "USE_ABILITY",
  "DAMAGE",
  "KNOCK_OUT",
  "TAKE_PRIZE",
  "ADD_TO_HAND",
  "SHUFFLE",
  "PUT_ON_TOP",
  "PUT_ON_BOTTOM",
  "RECOVER_TO_HAND",
  "DISCARD_FROM_HAND",
  "DISCARD_FROM_POKEMON",
  "ITEM_ACTIVATED",
  "TOOL_ACTIVATED",
  "MENU_CHOICE",
  "WIN",
  "LOSE",
  "UNPARSED",
] as const;

export type GameLogEntryKind = (typeof GAME_LOG_ENTRY_KINDS)[number];
```

#### Edit 2.2: Add export to package index

**File:** `packages/types/src/index.ts`

old_str:
```
export {
  GAME_ACTION_KINDS,
  GAME_EVENT_KINDS,
  GameActionSchema,
  GameEntrySchema,
  GameEventSchema,
  UnclassifiedSchema,
} from "./game-action.js";
export type {
  GameAction,
  GameEntry,
  GameEvent,
  UnclassifiedEntry,
} from "./game-action.js";
```

new_str:
```
export {
  GAME_ACTION_KINDS,
  GAME_EVENT_KINDS,
  GameActionSchema,
  GameEntrySchema,
  GameEventSchema,
  UnclassifiedSchema,
} from "./game-action.js";
export type {
  GameAction,
  GameEntry,
  GameEvent,
  UnclassifiedEntry,
} from "./game-action.js";

export {
  GAME_LOG_ENTRY_KINDS,
  GameLogEntrySchema,
} from "./game-log.js";
export type {
  GameLogEntry,
  GameLogEntryKind,
} from "./game-log.js";
```

### Verify GREEN:
```bash
pnpm --filter @pokedojo/types test -- game-log
# Expected: PASS — all 34 fixture decodes + rejection tests + kind-coverage test
pnpm --filter @pokedojo/types typecheck
# Expected: PASS
```

### Commit:
```bash
git add packages/types/src/game-log.ts packages/types/src/game-log.test.ts packages/types/src/index.ts
git commit -m "feat(types): add GameLogEntry schema for parsed PTCG Live game logs

34 discriminated variants covering the full vocabulary observed in a
real game log (setup, turn markers, draws, plays, transitions, combat,
prizes, deck manipulation, discards, effect activations, menu choices,
end, and UNPARSED fallback). Deliberately kept separate from
GameEntrySchema (which serves LLM-generated pro-replay scenarios) so
each vocabulary can evolve on its own axis.

Refs docs/specs/2026-07-06-deck-workshop.md"
```

---

## Pending Batches

- **Batch B — Parser scaffolding + tokenizer** (Tasks 3–4)
- **Batch C — Parser kind implementations** (Tasks 5–13)
- **Batch D — Parser wire-up + summary** (Tasks 14–15)
- **Batch E — Workspace storage** (Tasks 16–19)
- **Batch F — Web routes** (Tasks 20–22)
- **Batch G — Wire-in + E2E** (Tasks 23–25)

Pass 2 for each batch will be written just before executing the batch,
against the current state of the files (so `old_str` matches what's
actually on disk after earlier batches land).
