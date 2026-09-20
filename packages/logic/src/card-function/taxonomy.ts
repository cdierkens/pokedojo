import type { CardFunctionVerb, FunctionSource } from "@pokedojo/types";

/**
 * Card function taxonomy — definitions-as-data.
 *
 * `CARD_FUNCTION_DEFINITIONS` is the single source of truth for each verb's
 * meaning, allowed sources, and examples. It is rendered into both the
 * classifier and query-parser prompts (see `renderTaxonomyPrompt`) and used
 * for source/verb validation (see `isSourceAllowedForVerb`).
 *
 * The verb list and Effect Schemas live in `@pokedojo/types` (the schema's
 * `S.Literal` depends on them); this module holds the domain semantics and the
 * pure helpers that consume them.
 */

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

export const CARD_FUNCTION_DEFINITIONS: readonly CardFunctionDefinition[] = [
  { definition: "Draw cards to hand (draw-N, draw-to-size, discard-then-draw).", examples: ["Dudunsparce", "Drakloak", "Bibarel"], sources: ["ability", "attack", "supporter"], verb: "draw" },
  { definition: "Search the deck for a specific card, category, or named mechanic such as Pokémon ex, and put it into hand.", examples: ["Meowth ex", "Cyrano", "Secret Box", "Earthen Vessel"], sources: ["ability", "item", "supporter"], verb: "tutor" },
  { definition: "Look at and/or reorder the top of your own deck (scry / stack your next draws).", examples: ["Ciphermaniac's Codebreaking"], sources: ["ability", "item", "supporter"], targets: ["own-deck"], verb: "deck-stack" },
  { definition: "Attach extra energy or reduce energy cost, beyond the one-per-turn rule.", examples: ["Crispin", "Dark Patch", "Chien-Pao"], sources: ["item", "supporter", "ability"], targets: ["energy"], verb: "accel" },
  { definition: "Move energy already in play between your own Pokémon (not attaching new energy from hand/discard).", examples: ["Energy Switch"], sources: ["ability", "item"], targets: ["energy"], verb: "energy-transfer" },
  { definition: "Recover resources (Pokémon/energy/trainers) from discard.", examples: ["Night Stretcher", "Energy Recycler", "Lana's Aid"], sources: ["item", "supporter"], verb: "recover" },
  { definition: "Remove damage counters / heal HP.", examples: ["Jumbo Ice Cream", "Wally's", "AZ's"], sources: ["item", "supporter", "ability"], targets: ["damage"], verb: "heal" },
  { definition: "Remove special conditions (poison/burn/sleep/confusion/paralysis) from your Pokémon.", examples: ["Full Heal"], sources: ["ability", "item", "supporter"], targets: ["special-condition"], verb: "cleanse" },
  { definition: "Force an opponent's Pokémon (usually from the bench) into the Active spot. NEVER for effects that merely damage the bench.", examples: ["Boss's Orders", "Prime Catcher", "Counter Catcher", "Hariyama"], scopes: ["bench-to-active"], sources: ["supporter", "item", "ability", "attack"], targets: ["opponent-pokemon"], verb: "gust" },
  { definition: "Switch or retreat YOUR OWN Active Pokémon to the bench, including reducing or removing retreat cost.", examples: ["Switch", "Air Balloon", "Latias ex", "Rescue Board", "N's Castle"], sources: ["item", "tool", "ability", "supporter", "stadium"], targets: ["own-pokemon"], verb: "pivot" },
  { definition: "Return a Pokémon to its owner's hand, discarding attached cards. NEVER for switch-to-bench (pivot) or switch-opponent's-active (gust).", examples: ["Scoop Up Net", "Penny"], sources: ["ability", "attack", "item", "supporter"], targets: ["own-pokemon", "opponent-pokemon"], verb: "bounce" },
  { definition: "Prevent the opponent from playing items, supporters, or tools, using abilities, attacking, or retreating.", examples: ["Budew", "Watchtower", "Walrein", "Jamming Tower", "Scream Tail ex", "Sneasel"], sources: ["attack", "stadium", "ability"], targets: ["item", "ability", "retreat", "attack", "tool", "supporter"], verb: "lock" },
  { definition: "Disrupt the opponent's hand (shuffle away, discard, force a redraw).", examples: ["Iono", "Judge", "Unfair Stamp"], sources: ["supporter", "item"], targets: ["opponent-hand"], verb: "hand-disrupt" },
  { definition: "Remove the opponent's energy (discard from Pokémon/field).", examples: ["Enhanced Hammer", "Crushing Hammer"], sources: ["item", "attack"], targets: ["opponent-energy"], verb: "energy-deny" },
  { definition: "Discard cards from the opponent's deck.", examples: ["Xerosic's Machinations"], sources: ["supporter", "attack"], targets: ["opponent-deck"], verb: "mill" },
  { definition: "Discard cards from your OWN deck (thinning, setup, or discard-synergy). NOT mill (that targets the opponent's deck).", examples: ["PokéStop"], sources: ["ability", "item", "stadium", "supporter"], targets: ["own-deck"], verb: "self-mill" },  { definition: "Place damage counters across MULTIPLE of the opponent's Pokémon.", examples: ["Dragapult ex", "Froslass"], scopes: ["counters"], sources: ["attack", "ability"], targets: ["opponent-pokemon"], verb: "spread" },
  { definition: "Deal damage to / place damage counters on a SINGLE targeted Pokémon. NOT gust (no forced switch).", examples: ["Fezandipiti ex", "Dusknoir"], scopes: ["counters", "damage"], sources: ["attack", "ability"], targets: ["opponent-bench-pokemon", "opponent-pokemon"], verb: "snipe" },
  { definition: "Increase your own Pokémon's damage.", examples: ["Binding Mochi", "Black Belt's Training"], sources: ["tool", "supporter"], targets: ["own-damage"], verb: "boost" },
  { definition: "Copy an attack or ability (your own or the opponent's).", examples: ["Mew ex"], sources: ["ability", "attack"], targets: ["attack", "ability"], verb: "copy" },
  { definition: "Inflict a special condition (poison/burn/sleep/confusion/paralysis).", examples: ["Pecharunt ex"], sources: ["attack", "ability"], targets: ["special-condition"], verb: "condition" },
  { definition: "Prevent damage to the bench / reduce damage taken.", examples: ["Battle Cage", "Manaphy"], sources: ["stadium", "ability"], targets: ["bench", "damage"], verb: "protect" },
  { definition: "Manipulate prize cards — take extra prizes, reduce the opponent's prizes, or search/swap your own.", examples: ["Hisuian Heavy Ball", "Town Map"], sources: ["ability", "attack", "item", "supporter"], targets: ["prize"], verb: "prize" },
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

/**
 * True iff `target` is an allowed target for `verb`.
 *
 * A verb without a declared `targets` list is an open vocabulary — any target
 * is permitted. A verb with a declared list is closed — `target` must be one of
 * the listed values (the caller handles `null`/unspecified separately).
 */
export function isTargetAllowedForVerb(verb: CardFunctionVerb, target: string): boolean {
  const def = VERB_DEFS.get(verb);
  if (def?.targets === undefined) return true;
  return def.targets.includes(target);
}

/** Render the taxonomy definitions for injection into an LLM prompt. */
export function renderTaxonomyPrompt(): string {
  return CARD_FUNCTION_DEFINITIONS.map((def) => {
    const sources = def.sources.join(", ");
    const examples = def.examples.join(", ");
    const targets = def.targets ? ` (targets: ${def.targets.join(", ")})` : "";
    return `- ${def.verb}: ${def.definition} (sources: ${sources})${targets} e.g. ${examples}`;
  }).join("\n");
}
