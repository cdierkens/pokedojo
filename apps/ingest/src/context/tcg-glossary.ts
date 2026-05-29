/**
 * TCG Glossary — Game terminology for LLM context grounding.
 *
 * Dual-purpose: injected into Vertex AI context cache for parsing accuracy,
 * AND queryable as user-facing glossary content (fast-follow: Firestore collection).
 *
 * Categories:
 * - mechanic: Game actions/concepts that map to rules
 * - card-verb: Card names used as verbs in commentary
 * - format: Format-specific concepts and terms
 * - slang: Community shorthand
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface GlossaryEntry {
  readonly aliases: readonly string[];
  readonly category: "card-verb" | "format" | "mechanic" | "slang";
  readonly definition: string;
  readonly id: string;
  readonly relatedCards?: readonly string[];
  readonly term: string;
}

// ---------------------------------------------------------------------------
// Seed Data
// ---------------------------------------------------------------------------

export const TCG_GLOSSARY: readonly GlossaryEntry[] = [
  // --- Mechanics ---
  {
    aliases: ["gust", "gusted", "gusting", "gust effect", "drag up"],
    category: "mechanic",
    definition: "Forcing an opponent's benched Pokémon into the active position, bypassing their choice of active.",
    id: "gusting",
    relatedCards: ["Boss's Orders", "Escape Rope", "Counter Catcher", "Lysandre's Trump Card"],
    term: "Gusting",
  },
  {
    aliases: ["spread", "spreading", "spread damage"],
    category: "mechanic",
    definition: "Dealing damage to multiple Pokémon at once (both active and benched), rather than focusing on a single target.",
    id: "spread",
    term: "Spread",
  },
  {
    aliases: ["bench snipe", "snipe", "sniping", "bench hit"],
    category: "mechanic",
    definition: "Attacking or placing damage counters directly on a benched Pokémon, bypassing the active.",
    id: "bench-snipe",
    term: "Bench Snipe",
  },
  {
    aliases: ["prize trade", "prize exchange", "trading prizes", "prize map"],
    category: "mechanic",
    definition: "The exchange rate of knockouts — how many prize cards each player takes per KO. A favorable trade means taking more prizes per KO than your opponent.",
    id: "prize-trade",
    term: "Prize Trade",
  },
  {
    aliases: ["dead draw", "dead hand", "bricked"],
    category: "mechanic",
    definition: "Drawing cards that do not advance your game state or strategy — often a hand full of situational cards with no way to play them.",
    id: "dead-draw",
    term: "Dead Draw",
  },
  {
    aliases: ["whiff", "whiffed", "whiffing", "missed"],
    category: "mechanic",
    definition: "Failing to find or draw a card you needed — typically when using a search or draw effect that doesn't yield the desired result.",
    id: "whiff",
    term: "Whiff",
  },
  {
    aliases: ["attach", "attachment", "attaching", "attach energy"],
    category: "mechanic",
    definition: "Placing an Energy card from your hand onto one of your Pokémon. Players get one manual attachment per turn unless a card effect grants more.",
    id: "attach",
    term: "Attach",
  },
  {
    aliases: ["retreat", "retreating", "fell back", "pivot"],
    category: "mechanic",
    definition: "Moving the active Pokémon to the bench by paying its retreat cost in Energy, then promoting a benched Pokémon.",
    id: "retreat",
    term: "Retreat",
  },
  {
    aliases: ["evolve", "evolved", "evolution", "evolving"],
    category: "mechanic",
    definition: "Playing a higher-stage Pokémon card on top of its pre-evolution. Cannot be done on the same turn a Pokémon was played or already evolved.",
    id: "evolve",
    term: "Evolve",
  },
  {
    aliases: ["setup", "setting up", "set up"],
    category: "mechanic",
    definition: "The early-game process of establishing your board — benching basics, attaching energy, drawing into key pieces.",
    id: "setup",
    term: "Setup",
  },
  {
    aliases: ["donk", "donked", "turn 1 KO"],
    category: "mechanic",
    definition: "Winning the game on the first turn by knocking out the opponent's only Pokémon before they get to play.",
    id: "donk",
    term: "Donk",
  },
  {
    aliases: ["check step", "check-step KO", "between turns", "poison KO"],
    category: "mechanic",
    definition: "Knockouts that occur between turns from Special Conditions (Poison/Burn damage counters placed during the Pokémon Checkup step).",
    id: "check-step-ko",
    term: "Check-Step KO",
  },
  {
    aliases: ["scoop", "scoop up", "pick up", "bounce"],
    category: "mechanic",
    definition: "Returning a Pokémon from play to hand or deck, removing all cards attached to it. Used to deny prizes or reuse abilities.",
    id: "scoop",
    relatedCards: ["Super Scoop Up", "Scoop Up Cyclone", "AZ"],
    term: "Scoop Up",
  },
  {
    aliases: ["energy acceleration", "accel", "ramp", "energy ramp"],
    category: "mechanic",
    definition: "Attaching extra Energy beyond the one-per-turn manual attachment, via abilities or Trainer effects.",
    id: "energy-accel",
    term: "Energy Acceleration",
  },

  // --- Card-as-Verb ---
  {
    aliases: ["iono'd", "iono", "got iono'd"],
    category: "card-verb",
    definition: "Being forced to shuffle your hand into your deck and draw cards equal to your remaining prize cards (via the Iono supporter).",
    id: "ionod",
    relatedCards: ["Iono"],
    term: "Iono'd",
  },
  {
    aliases: ["boss", "bossed", "boss'd", "boss up"],
    category: "card-verb",
    definition: "Using Boss's Orders to force an opponent's benched Pokémon into the active position.",
    id: "bossd",
    relatedCards: ["Boss's Orders"],
    term: "Boss'd",
  },
  {
    aliases: ["N'd", "N", "got N'd", "N to 1", "N'd to 1"],
    category: "card-verb",
    definition: "Both players shuffle hands into deck and draw cards equal to their remaining prizes. 'N to 1' means reducing opponent to a 1-card hand.",
    id: "nd",
    relatedCards: ["N"],
    term: "N'd",
  },
  {
    aliases: ["judge'd", "judged", "got judged"],
    category: "card-verb",
    definition: "Both players shuffle hands into deck and draw exactly 4 cards (via the Judge supporter).",
    id: "judged",
    relatedCards: ["Judge"],
    term: "Judge'd",
  },
  {
    aliases: ["roxanne'd", "roxanne", "got roxanne'd"],
    category: "card-verb",
    definition: "Opponent draws 2 cards while you draw 6 (Roxanne supporter, playable only when opponent has 3 or fewer prizes remaining).",
    id: "roxanned",
    relatedCards: ["Roxanne"],
    term: "Roxanne'd",
  },
  {
    aliases: ["research", "professor's research", "researched"],
    category: "card-verb",
    definition: "Discarding your entire hand and drawing 7 new cards (via Professor's Research supporter).",
    id: "research",
    relatedCards: ["Professor's Research"],
    term: "Research",
  },

  // --- Format Concepts ---
  {
    aliases: ["two-prizer", "2-prizer", "multi-prizer", "three-prizer", "3-prizer"],
    category: "format",
    definition: "A Pokémon that gives up 2 (or 3) prize cards when knocked out — ex, VSTAR, VMAX, GX, EX, Tag Team. Powerful but higher-risk.",
    id: "two-prizer",
    term: "Two-Prizer",
  },
  {
    aliases: ["single-prizer", "1-prizer", "one-prizer"],
    category: "format",
    definition: "A Pokémon that gives up only 1 prize card when knocked out. Often used as attackers in decks that aim for favorable prize trades.",
    id: "single-prizer",
    term: "Single-Prizer",
  },
  {
    aliases: ["rule box", "rulebox", "Rule Box Pokémon"],
    category: "format",
    definition: "Any Pokémon with a rule printed in a box below their art (ex, V, VSTAR, VMAX, GX, etc.). These give up extra prizes and are affected by certain counters.",
    id: "rule-box",
    term: "Rule Box",
  },
  {
    aliases: ["format", "standard format", "rotation"],
    category: "format",
    definition: "The set of cards legal for competitive play. Standard rotates yearly, removing older sets. Regulation marks (letters) determine legality.",
    id: "standard-format",
    term: "Standard Format",
  },
  {
    aliases: ["tech", "tech card", "teched in", "one-of"],
    category: "format",
    definition: "A card included at low count (usually 1) specifically to counter a popular strategy or matchup.",
    id: "tech",
    term: "Tech Card",
  },

  // --- Slang ---
  {
    aliases: ["brick", "bricked", "bricking"],
    category: "slang",
    definition: "Having a completely unplayable opening hand with no supporters, basics, or ways to advance the game state.",
    id: "brick",
    term: "Brick",
  },
  {
    aliases: ["pop off", "popped off", "popping off"],
    category: "slang",
    definition: "Having an explosive turn with many impactful actions — typically drawing through a large portion of the deck and making multiple strong plays.",
    id: "pop-off",
    term: "Pop Off",
  },
  {
    aliases: ["top deck", "top-decked", "ripped"],
    category: "slang",
    definition: "Drawing exactly the card needed off the top of the deck when no other options remain — implies luck.",
    id: "top-deck",
    term: "Top Deck",
  },
  {
    aliases: ["lethal", "game", "checkmate"],
    category: "slang",
    definition: "A board state where the player can take their final prize cards this turn to win the game.",
    id: "lethal",
    term: "Lethal",
  },
];

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

/**
 * Format the glossary as structured text for LLM context injection.
 */
export function formatGlossaryForContext(entries: readonly GlossaryEntry[]): string {
  const sections: Record<string, string[]> = {
    "card-verb": [],
    "format": [],
    "mechanic": [],
    "slang": [],
  };

  for (const entry of entries) {
    const aliasStr = entry.aliases.length > 0 ? ` (also: ${entry.aliases.join(", ")})` : "";
    sections[entry.category].push(`- **${entry.term}**${aliasStr}: ${entry.definition}`);
  }

  const lines: string[] = ["## TCG Glossary\n"];

  if (sections.mechanic.length > 0) {
    lines.push("### Game Mechanics\n", ...sections.mechanic, "");
  }
  if (sections["card-verb"].length > 0) {
    lines.push("### Card-as-Verb (commentary shorthand)\n", ...sections["card-verb"], "");
  }
  if (sections.format.length > 0) {
    lines.push("### Format Concepts\n", ...sections.format, "");
  }
  if (sections.slang.length > 0) {
    lines.push("### Community Slang\n", ...sections.slang, "");
  }

  return lines.join("\n");
}
