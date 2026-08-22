import { Schema as S } from "effect";

/**
 * Card Function taxonomy — the 17-function vocabulary.
 *
 * The unit is a relation: function (verb) × target (object) × source (form)
 * × scope, plus a primary flag and strength.
 *
 * `CARD_FUNCTION_DEFINITIONS` is the single source of truth for each verb's
 * meaning, allowed sources, and examples. It is rendered into both the
 * classifier and query-parser prompts (see `renderTaxonomyPrompt`) and used
 * for source/verb validation (see `isSourceAllowedForVerb`).
 */

export const CARD_FUNCTION_VERBS = [
  "draw",
  "tutor",
  "accel",
  "recover",
  "heal",
  "gust",
  "pivot",
  "lock",
  "hand-disrupt",
  "energy-deny",
  "mill",
  "spread",
  "snipe",
  "boost",
  "condition",
  "protect",
  "ramp",
] as const;

export type CardFunctionVerb = (typeof CARD_FUNCTION_VERBS)[number];

export const FUNCTION_SOURCES = [
  "ability",
  "attack",
  "item",
  "supporter",
  "stadium",
  "tool",
  "pokemon",
  "energy",
] as const;

/** Canonical semantics for one verb — the single source of truth for prompts + validation. */
export interface CardFunctionDefinition {
  /** One or two sentences describing what the verb means. */
  readonly definition: string;
  readonly examples: readonly string[];
  /** Allowed `scope` values (undefined when open vocabulary). */
  readonly scopes?: readonly string[];
  /** Allowed `source` values. The classifier may NOT emit a source outside this set. */
  readonly sources: readonly FunctionSource[];
  /** Allowed `target` values (undefined when open vocabulary). */
  readonly targets?: readonly string[];
  readonly verb: CardFunctionVerb;
}

export type FunctionSource = (typeof FUNCTION_SOURCES)[number];

export const CARD_FUNCTION_DEFINITIONS: readonly CardFunctionDefinition[] = [
  { definition: "Draw cards to hand (draw-N, draw-to-size, discard-then-draw).", examples: ["Dudunsparce", "Drakloak", "Bibarel"], sources: ["ability", "attack", "supporter"], verb: "draw" },
  { definition: "Search the deck for a specific card and put it into hand.", examples: ["Meowth ex", "Secret Box", "Earthen Vessel"], sources: ["ability", "item", "supporter"], verb: "tutor" },
  { definition: "Attach extra energy or reduce energy cost, beyond the one-per-turn rule.", examples: ["Crispin", "Dark Patch", "Chien-Pao"], sources: ["item", "supporter", "ability"], targets: ["energy"], verb: "accel" },
  { definition: "Recover resources (Pokémon/energy/trainers) from discard.", examples: ["Night Stretcher", "Energy Recycler", "Lana's Aid"], sources: ["item", "supporter"], verb: "recover" },
  { definition: "Remove damage counters / heal HP.", examples: ["Jumbo Ice Cream", "Wally's", "AZ's"], sources: ["item", "supporter", "ability"], targets: ["damage"], verb: "heal" },
  { definition: "Force an opponent's Pokémon (usually from the bench) into the Active spot. NEVER for effects that merely damage the bench.", examples: ["Boss's Orders", "Prime Catcher", "Counter Catcher", "Hariyama"], scopes: ["bench-to-active"], sources: ["supporter", "item", "ability", "attack"], targets: ["opponent-pokemon"], verb: "gust" },
  { definition: "Switch or retreat YOUR OWN Active Pokémon to the bench.", examples: ["Switch", "Air Balloon", "Latias ex", "Rescue Board"], sources: ["item", "tool", "ability", "supporter"], targets: ["own-pokemon"], verb: "pivot" },
  { definition: "Prevent the opponent from playing items, using abilities, or retreating.", examples: ["Budew", "Watchtower"], sources: ["attack", "stadium", "ability"], verb: "lock" },
  { definition: "Disrupt the opponent's hand (shuffle away, discard, force a redraw).", examples: ["Iono", "Judge", "Unfair Stamp"], sources: ["supporter", "item"], targets: ["opponent-hand"], verb: "hand-disrupt" },
  { definition: "Remove the opponent's energy (discard from Pokémon/field).", examples: ["Enhanced Hammer", "Crushing Hammer"], sources: ["item", "attack"], targets: ["opponent-energy"], verb: "energy-deny" },
  { definition: "Discard cards from the opponent's deck.", examples: ["Xerosic's Machinations"], sources: ["supporter", "attack"], targets: ["opponent-deck"], verb: "mill" },
  { definition: "Place damage counters across MULTIPLE of the opponent's Pokémon.", examples: ["Dragapult ex", "Froslass"], scopes: ["counters"], sources: ["attack", "ability"], targets: ["opponent-pokemon"], verb: "spread" },
  { definition: "Deal damage to a SINGLE targeted Pokémon on the opponent's bench. NOT gust (no forced switch).", examples: ["Fezandipiti ex", "Dusknoir"], scopes: ["counters", "damage"], sources: ["attack", "ability"], targets: ["opponent-bench-pokemon"], verb: "snipe" },
  { definition: "Increase your own Pokémon's damage.", examples: ["Binding Mochi", "Black Belt's Training"], sources: ["tool", "supporter"], targets: ["own-damage"], verb: "boost" },
  { definition: "Inflict a special condition (poison/burn/sleep/confusion/paralysis).", examples: ["Pecharunt ex"], sources: ["attack", "ability"], targets: ["special-condition"], verb: "condition" },
  { definition: "Prevent damage to the bench / reduce damage taken.", examples: ["Battle Cage", "Manaphy"], sources: ["stadium", "ability"], targets: ["bench", "damage"], verb: "protect" },
  { definition: "Provide energy directly from deck/discard in bulk (energy-provide).", examples: ["Meganium", "Neo Upper Energy"], sources: ["ability", "energy"], targets: ["energy-provide"], verb: "ramp" },
];

const VERB_DEFS: ReadonlyMap<CardFunctionVerb, CardFunctionDefinition> = new Map(
  CARD_FUNCTION_DEFINITIONS.map((def) => [def.verb, def]),
);

/** True iff `source` is an allowed source for `verb`. */
export function isSourceAllowedForVerb(verb: CardFunctionVerb, source: FunctionSource): boolean {
  const def = VERB_DEFS.get(verb);
  return def?.sources.includes(source) === true;
}

/** Render the taxonomy definitions for injection into an LLM prompt. */
export function renderTaxonomyPrompt(): string {
  return CARD_FUNCTION_DEFINITIONS.map((def) => {
    const sources = def.sources.join(", ");
    const examples = def.examples.join(", ");
    return `- ${def.verb}: ${def.definition} (sources: ${sources}) e.g. ${examples}`;
  }).join("\n");
}

/** A single function relation on a card. */
export const CardFunctionEntrySchema = S.Struct({
  confidence: S.Number,
  function: S.Literal(...CARD_FUNCTION_VERBS),
  primary: S.Boolean,
  scope: S.NullOr(S.String),
  source: S.Literal(...FUNCTION_SOURCES),
  strength: S.Number,
  target: S.NullOr(S.String),
});

export type CardFunctionEntry = S.Schema.Type<typeof CardFunctionEntrySchema>;

/** A card's function classification, stored in the `card_functions` collection. */
export const CardFunctionsSchema = S.Struct({
  cardId: S.String,
  classifiedAt: S.String,
  classifiedBy: S.Literal("llm", "manual", "seed"),
  entries: S.Array(CardFunctionEntrySchema),
  functions: S.Array(S.String),
});

export type CardFunctions = S.Schema.Type<typeof CardFunctionsSchema>;

/** Confidence threshold below which a tag is flagged for human review. */
export const LOW_CONFIDENCE_THRESHOLD = 0.7;
