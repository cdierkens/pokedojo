import { Schema as S } from "effect";

// ---------------------------------------------------------------------------
// Shared Meta Schemas
// ---------------------------------------------------------------------------

const CardMeta = S.Struct({
  cardId: S.String.pipe(S.annotations({ description: "TCGDex card ID" })),
});

const CardTargetMeta = S.Struct({
  cardId: S.String.pipe(S.annotations({ description: "TCGDex card ID" })),
  targetId: S.String.pipe(S.annotations({ description: "Card ID of the target Pokémon" })),
});

const AttackMeta = S.Struct({
  attackName: S.String,
  damage: S.optional(S.Number),
});

const AbilityMeta = S.Struct({
  abilityName: S.String,
  cardId: S.String,
});

const RetreatMeta = S.Struct({
  costPaid: S.Number,
});

const SwitchMeta = S.Struct({
  targetId: S.String,
});

const PrizeMeta = S.Struct({
  count: S.Number,
});

const EmptyMeta = S.Struct({});

// ---------------------------------------------------------------------------
// GameAction — Player Decisions (14 variants)
// ---------------------------------------------------------------------------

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
const Promote = S.Struct({ kind: S.Literal("PROMOTE"), meta: SwitchMeta });
const TakePrize = S.Struct({ kind: S.Literal("TAKE_PRIZE"), meta: PrizeMeta });
const Pass = S.Struct({ kind: S.Literal("PASS"), meta: EmptyMeta });
const Concede = S.Struct({ kind: S.Literal("CONCEDE"), meta: EmptyMeta });

export const GameActionSchema = S.Union(
  PlayItem, PlaySupporter, PlayStadium, PlayTool,
  PlayPokemon, Evolve, AttachEnergy, Retreat,
  Attack, UseAbility, SwitchActive, Promote, TakePrize,
  Pass, Concede,
);

export type GameAction = S.Schema.Type<typeof GameActionSchema>;

// ---------------------------------------------------------------------------
// GameEvent — Consequences / Game-State Changes (9 variants)
// ---------------------------------------------------------------------------

const KnockOut = S.Struct({
  kind: S.Literal("KNOCK_OUT"),
  meta: S.Struct({ source: S.optional(S.String), targetId: S.String }),
});
const DrawForTurn = S.Struct({
  kind: S.Literal("DRAW_FOR_TURN"),
  meta: S.Struct({ count: S.Number }),
});
const CoinFlip = S.Struct({
  kind: S.Literal("COIN_FLIP"),
  meta: S.Struct({ reason: S.String, result: S.Literal("heads", "tails") }),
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
  meta: S.Struct({ amount: S.Number, source: S.optional(S.String), targetId: S.String }),
});

export const GameEventSchema = S.Union(
  KnockOut, DrawForTurn, CoinFlip, Mulligan,
  SetUp, DeckOut, BenchOut, SpecialConditionCheck, Damage,
);

export type GameEvent = S.Schema.Type<typeof GameEventSchema>;

// ---------------------------------------------------------------------------
// Unclassified — Gap Detection
// ---------------------------------------------------------------------------

const Unclassified = S.Struct({
  kind: S.Literal("UNCLASSIFIED"),
  raw_description: S.String,
});

export const UnclassifiedSchema = Unclassified;
export type UnclassifiedEntry = S.Schema.Type<typeof UnclassifiedSchema>;

// ---------------------------------------------------------------------------
// GameEntry — Union of all action/event/unclassified
// ---------------------------------------------------------------------------

export const GameEntrySchema = S.Union(GameActionSchema, GameEventSchema, Unclassified);

export type GameEntry = S.Schema.Type<typeof GameEntrySchema>;

// ---------------------------------------------------------------------------
// Constants — All valid action/event kind literals for prompt generation
// ---------------------------------------------------------------------------

export const GAME_ACTION_KINDS = [
  "PLAY_ITEM", "PLAY_SUPPORTER", "PLAY_STADIUM", "PLAY_TOOL",
  "PLAY_POKEMON", "EVOLVE", "ATTACH_ENERGY", "RETREAT",
  "ATTACK", "USE_ABILITY", "SWITCH_ACTIVE", "PROMOTE", "TAKE_PRIZE",
  "PASS", "CONCEDE",
] as const;

export const GAME_EVENT_KINDS = [
  "KNOCK_OUT", "DRAW_FOR_TURN", "COIN_FLIP", "MULLIGAN",
  "SET_UP", "DECK_OUT", "BENCH_OUT", "SPECIAL_CONDITION_CHECK", "DAMAGE",
] as const;
