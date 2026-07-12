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
      reason: S.String,
      result: S.Literal("heads", "tails"),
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
      position: Position,
      targetName: S.String,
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
      position: Position,
      toName: S.String,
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
  amount: S.Number,
  label: S.String,
});

const Attack = S.extend(
  EntryBase,
  S.Struct({
    kind: S.Literal("ATTACK"),
    meta: S.Struct({
      attackName: S.String,
      breakdown: S.Array(DamageBreakdownItem),
      damage: S.Number,
      targetName: S.String,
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
      amount: S.Number,
      targetName: S.String,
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
