# Game Action Taxonomy

> **Issue:** [#106](https://github.com/cdierkens/pokedojo/issues/106)  
> **Status:** Approved  
> **Date:** 2026-05-31

## Problem

The pipeline has two incompatible action schemas:

1. **Extraction prompt** (`apps/ingest/src/transform/decision-trainer/schemas.ts`):  
   `play_card, bench, draw, evolve, promote, search_deck, attach_energy, attack, retreat, use_ability, other`

2. **Scenario Player** (`packages/types/src/pro-replay.ts`):  
   `PLAY_ITEM, PLAY_SUPPORTER, PLAY_POKEMON, PLAY_STADIUM, PLAY_TOOL, ATTACH_ENERGY, ATTACK, PASS, RETREAT, USE_ABILITY`

These don't align. The extraction schema conflates card subtypes into `play_card`, includes events like `draw` as actions, and uses `other` as a catch-all that hides taxonomy gaps. The scenario player schema is closer to reality but misses several game actions (EVOLVE, TAKE_PRIZE, CONCEDE, SWITCH_ACTIVE) and conflates player decisions with game events.

## Evidence

Real VOD transcripts (BigQuery `vod_transcript` rows from Play Pokémon channel) confirm:

- Every commentator-described action maps to one of our 14 GameActions
- "Ultra Ball" / "Buddy-Buddy Poffin" → PLAY_ITEM (search is a sub-effect, never a standalone decision)
- "Discard two cards" → cost of playing an item, not a player decision
- "Dragon headbutt for 70" → ATTACK with attackName + damage
- "Turn attachment" → ATTACH_ENERGY
- "Pass" → PASS
- "Take prize card" → TAKE_PRIZE
- "Replace the stadium" → PLAY_STADIUM
- "Evolve into Drakloak" → EVOLVE
- "Recon directive" (ability) → USE_ABILITY
- "Hilda" → PLAY_SUPPORTER

SEARCH_DECK and DISCARD_CHOICE are never narrated as standalone player decisions — they are always sub-effects of card plays.

## Design

### Discriminated Union: GameAction vs GameEvent

| Concept | Definition |
|---------|-----------|
| **GameAction** | A player decision — something you choose to do on your turn |
| **GameEvent** | A consequence or game-state change triggered by rules or actions |

### GameAction Types (14)

Each action carries a typed `meta` with exactly the fields it needs.

| Kind | Meta | Description |
|------|------|-------------|
| `PLAY_ITEM` | `{ cardId: string }` | Play an Item card from hand |
| `PLAY_SUPPORTER` | `{ cardId: string }` | Play a Supporter card from hand |
| `PLAY_STADIUM` | `{ cardId: string }` | Play a Stadium card from hand |
| `PLAY_TOOL` | `{ cardId: string, targetId: string }` | Attach a Tool to a Pokémon |
| `PLAY_POKEMON` | `{ cardId: string }` | Place a Basic Pokémon onto the bench |
| `EVOLVE` | `{ cardId: string, targetId: string }` | Evolve a Pokémon in play |
| `ATTACH_ENERGY` | `{ cardId: string, targetId: string }` | Attach an energy card to a Pokémon |
| `RETREAT` | `{ costPaid: number }` | Pay retreat cost, move active to bench |
| `ATTACK` | `{ attackName: string, damage?: number }` | Declare an attack |
| `USE_ABILITY` | `{ cardId: string, abilityName: string }` | Use a Pokémon's Ability |
| `SWITCH_ACTIVE` | `{ targetId: string }` | Choose which benched Pokémon becomes active |
| `TAKE_PRIZE` | `{ count: number }` | Pick up prize card(s) after a KO |
| `PASS` | `{}` | End your turn without further action |
| `CONCEDE` | `{}` | Forfeit the game |

### GameEvent Types (9)

Events carry meta relevant to the event type.

| Kind | Meta | Description |
|------|------|-------------|
| `KNOCK_OUT` | `{ targetId: string, source?: string }` | A Pokémon is knocked out |
| `DRAW_FOR_TURN` | `{ count: number }` | Mandatory draw at turn start |
| `COIN_FLIP` | `{ result: "heads" \| "tails", reason: string }` | A coin flip occurred |
| `MULLIGAN` | `{ player: "p1" \| "p2" }` | Player revealed no basics in opening hand |
| `SET_UP` | `{}` | Initial game setup phase |
| `DECK_OUT` | `{ player: "p1" \| "p2" }` | A player has no cards to draw |
| `BENCH_OUT` | `{ player: "p1" \| "p2" }` | A player has no Pokémon in play |
| `SPECIAL_CONDITION_CHECK` | `{ condition: string, result: string }` | Between-turns condition check |
| `DAMAGE` | `{ targetId: string, amount: number, source?: string }` | Damage placed (spread, ability, etc.) |

### Unclassified Variant

```typescript
{ kind: "UNCLASSIFIED", raw_description: string }
```

Any action/event the LLM cannot map to the taxonomy gets captured as `UNCLASSIFIED` with the raw text. This enables data-driven taxonomy evolution without losing information.

## Schema Shape (Effect Schema)

```typescript
// packages/types/src/game-action.ts

import { Schema as S } from "effect";

// --- Meta schemas (per action type) ---

const CardMeta = S.Struct({ cardId: S.String });
const CardTargetMeta = S.Struct({ cardId: S.String, targetId: S.String });
const AttackMeta = S.Struct({ attackName: S.String, damage: S.optional(S.Number) });
const AbilityMeta = S.Struct({ cardId: S.String, abilityName: S.String });
const RetreatMeta = S.Struct({ costPaid: S.Number });
const SwitchMeta = S.Struct({ targetId: S.String });
const PrizeMeta = S.Struct({ count: S.Number });
const EmptyMeta = S.Struct({});

// --- GameAction (player decisions) ---

const PlayItem = S.Struct({ kind: S.Literal("PLAY_ITEM"), meta: CardMeta });
const PlaySupporter = S.Struct({ kind: S.Literal("PLAY_SUPPORTER"), meta: CardMeta });
const PlayStadium = S.Struct({ kind: S.Literal("PLAY_STADIUM"), meta: CardMeta });
const PlayTool = S.Struct({ kind: S.Literal("PLAY_TOOL"), meta: CardTargetMeta });
const PlayPokemon = S.Struct({ kind: S.Literal("PLAY_POKEMON"), meta: CardMeta });
const Evolve = S.Struct({ kind: S.Literal("EVOLVE"), meta: CardTargetMeta });
const AttachEnergy = S.Struct({ kind: S.Literal("ATTACH_ENERGY"), meta: CardTargetMeta });
const Retreat = S.Struct({ kind: S.Literal("RETREAT"), meta: RetreatMeta });
const Attack = S.Struct({ kind: S.Literal("ATTACK"), meta: AttackMeta });
const UseAbility = S.Struct({ kind: S.Literal("USE_ABILITY"), meta: AbilityMeta });
const SwitchActive = S.Struct({ kind: S.Literal("SWITCH_ACTIVE"), meta: SwitchMeta });
const TakePrize = S.Struct({ kind: S.Literal("TAKE_PRIZE"), meta: PrizeMeta });
const Pass = S.Struct({ kind: S.Literal("PASS"), meta: EmptyMeta });
const Concede = S.Struct({ kind: S.Literal("CONCEDE"), meta: EmptyMeta });

export const GameActionSchema = S.Union(
  PlayItem, PlaySupporter, PlayStadium, PlayTool,
  PlayPokemon, Evolve, AttachEnergy, Retreat,
  Attack, UseAbility, SwitchActive, TakePrize,
  Pass, Concede,
);

// --- GameEvent (consequences / game-state changes) ---

const KnockOut = S.Struct({
  kind: S.Literal("KNOCK_OUT"),
  meta: S.Struct({ targetId: S.String, source: S.optional(S.String) }),
});
const DrawForTurn = S.Struct({
  kind: S.Literal("DRAW_FOR_TURN"),
  meta: S.Struct({ count: S.Number }),
});
const CoinFlip = S.Struct({
  kind: S.Literal("COIN_FLIP"),
  meta: S.Struct({ result: S.Literal("heads", "tails"), reason: S.String }),
});
const Mulligan = S.Struct({
  kind: S.Literal("MULLIGAN"),
  meta: S.Struct({ player: S.Literal("p1", "p2") }),
});
const SetUp = S.Struct({ kind: S.Literal("SET_UP"), meta: EmptyMeta });
const DeckOut = S.Struct({
  kind: S.Literal("DECK_OUT"),
  meta: S.Struct({ player: S.Literal("p1", "p2") }),
});
const BenchOut = S.Struct({
  kind: S.Literal("BENCH_OUT"),
  meta: S.Struct({ player: S.Literal("p1", "p2") }),
});
const SpecialConditionCheck = S.Struct({
  kind: S.Literal("SPECIAL_CONDITION_CHECK"),
  meta: S.Struct({ condition: S.String, result: S.String }),
});
const Damage = S.Struct({
  kind: S.Literal("DAMAGE"),
  meta: S.Struct({ targetId: S.String, amount: S.Number, source: S.optional(S.String) }),
});

export const GameEventSchema = S.Union(
  KnockOut, DrawForTurn, CoinFlip, Mulligan,
  SetUp, DeckOut, BenchOut, SpecialConditionCheck, Damage,
);

// --- Unclassified (gap detection) ---

const Unclassified = S.Struct({
  kind: S.Literal("UNCLASSIFIED"),
  raw_description: S.String,
});

// --- Combined schema ---

export const GameEntrySchema = S.Union(GameActionSchema, GameEventSchema, Unclassified);

export type GameAction = S.Schema.Type<typeof GameActionSchema>;
export type GameEvent = S.Schema.Type<typeof GameEventSchema>;
export type GameEntry = S.Schema.Type<typeof GameEntrySchema>;
```

## Audit Mechanism

### Pipeline Behavior

When the extraction pipeline produces `UNCLASSIFIED` entries:

1. **Store inline** — the scenario document in Firestore includes the unclassified entries as-is (they're valid `GameEntry` values)
2. **Structured log** — emit a WARNING-level log per-run:
   ```json
   {
     "severity": "WARNING",
     "message": "Taxonomy gap detected",
     "taxonomy_gap": true,
     "run_id": "...",
     "count": 3,
     "samples": ["raw text 1", "raw text 2", "raw text 3"]
   }
   ```
3. **GCP alert** — log-based metric on `taxonomy_gap=true` → alert policy → notification (email)

### Pull-Based Audit

Query Firestore for scenarios containing UNCLASSIFIED entries to batch-review gaps and decide whether to add new action types.

## Scope

This ticket delivers **schema only** in `packages/types/src/game-action.ts`:

- [ ] Effect Schema definitions for all 14 GameActions + 9 GameEvents + UNCLASSIFIED
- [ ] Exported TypeScript types
- [ ] Unit tests for schema encode/decode round-trips
- [ ] Export from `packages/types` barrel

**Explicitly out of scope** (follow-up tickets):
- Updating the extraction prompt to use new taxonomy
- Updating the scenario player XState machine
- Updating Firestore seed data
- Implementing the GCP alert/logging
- Pipeline integration

## Migration Path

1. **This ticket** — define schema in `packages/types`
2. **Follow-up: extraction prompt** — update LLM prompt to produce new action kinds
3. **Follow-up: pipeline integration** — wire schema validation + UNCLASSIFIED logging
4. **Follow-up: scenario player** — update XState machine to consume new types
5. **Follow-up: seed data** — migrate existing Firestore scenarios to new schema
