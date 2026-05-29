/**
 * Card Nicknames — Maps canonical card names to community shorthand.
 *
 * Used in LLM context grounding: only nicknames for cards in the active
 * match's decklists are injected, keeping context focused and accurate.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CardNicknameEntry {
  readonly canonicalName: string;
  readonly nicknames: readonly string[];
}

// ---------------------------------------------------------------------------
// Nickname Map
// ---------------------------------------------------------------------------

/**
 * Hardcoded map of popular card nicknames. Keyed by canonical card name
 * (as printed). Expand this as new meta decks emerge.
 */
export const CARD_NICKNAMES: readonly CardNicknameEntry[] = [
  // --- Pokémon ex ---
  { canonicalName: "Charizard ex", nicknames: ["Zard", "Char", "Charizard"] },
  { canonicalName: "Dragapult ex", nicknames: ["Pult", "Dragapult", "Draga"] },
  { canonicalName: "Gardevoir ex", nicknames: ["Garde", "Gardy", "Gardevoir"] },
  { canonicalName: "Giratina VSTAR", nicknames: ["Tina", "Gira", "Giratina"] },
  { canonicalName: "Lugia VSTAR", nicknames: ["Lugia"] },
  { canonicalName: "Arceus VSTAR", nicknames: ["Arceus", "Ceus"] },
  { canonicalName: "Mew VMAX", nicknames: ["Mew", "Mew Box"] },
  { canonicalName: "Roaring Moon ex", nicknames: ["Roaring Moon", "RoMo", "Moon"] },
  { canonicalName: "Chien-Pao ex", nicknames: ["Chien-Pao", "Pao", "Ice Dog"] },
  { canonicalName: "Miraidon ex", nicknames: ["Miraidon", "Mirai"] },
  { canonicalName: "Snorlax Stall", nicknames: ["Snorlax", "Lax"] },
  { canonicalName: "Pidgeot ex", nicknames: ["Pidgeot", "Pidgey", "Pidgy"] },
  { canonicalName: "Comfey", nicknames: ["Comfey", "Flower"] },
  { canonicalName: "Lumineon V", nicknames: ["Lumi", "Lumineon"] },
  { canonicalName: "Crobat V", nicknames: ["Crobat", "Bat"] },
  { canonicalName: "Regidrago VSTAR", nicknames: ["Drago", "Regi", "Regidrago"] },
  { canonicalName: "Terapagos ex", nicknames: ["Tera", "Terapagos"] },
  { canonicalName: "Raging Bolt ex", nicknames: ["Raging Bolt", "RaBo", "Bolt"] },
  { canonicalName: "Iron Thorns ex", nicknames: ["Thorns", "Iron Thorns"] },
  { canonicalName: "Iron Hands ex", nicknames: ["Hands", "Iron Hands"] },
  { canonicalName: "Ceruledge ex", nicknames: ["Ceru", "Ceruledge"] },

  // --- Key Trainers/Supporters ---
  { canonicalName: "Boss's Orders", nicknames: ["Boss", "Boss's"] },
  { canonicalName: "Professor's Research", nicknames: ["Research", "Prof Research", "Prof"] },
  { canonicalName: "Iono", nicknames: ["Iono"] },
  { canonicalName: "Arven", nicknames: ["Arven"] },
  { canonicalName: "Irida", nicknames: ["Irida"] },
  { canonicalName: "Roxanne", nicknames: ["Rox", "Roxanne"] },
  { canonicalName: "Colress's Experiment", nicknames: ["Colress", "Experiment"] },
  { canonicalName: "Rare Candy", nicknames: ["Candy", "RC"] },
  { canonicalName: "Ultra Ball", nicknames: ["Ultra", "UB"] },
  { canonicalName: "Nest Ball", nicknames: ["Nest"] },
  { canonicalName: "Battle VIP Pass", nicknames: ["VIP", "VIP Pass"] },
  { canonicalName: "Counter Catcher", nicknames: ["Counter", "CC"] },
  { canonicalName: "Prime Catcher", nicknames: ["Prime", "Prime Catch"] },
  { canonicalName: "Escape Rope", nicknames: ["Rope", "Escape"] },
  { canonicalName: "Switch", nicknames: ["Switch"] },
  { canonicalName: "Switch Cart", nicknames: ["Cart", "Switch Cart"] },
  { canonicalName: "Forest Seal Stone", nicknames: ["Seal Stone", "FSS", "Forest Seal"] },
  { canonicalName: "Earthen Vessel", nicknames: ["Vessel", "EV"] },
  { canonicalName: "Night Stretcher", nicknames: ["Stretcher", "NS"] },
  { canonicalName: "Super Rod", nicknames: ["Rod", "Super Rod"] },
  { canonicalName: "Temple of Sinnoh", nicknames: ["Temple", "Sinnoh"] },
  { canonicalName: "Path to the Peak", nicknames: ["Path", "Peak", "PTTP"] },
  { canonicalName: "Collapsed Stadium", nicknames: ["Collapsed", "Stadium"] },
];

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

/**
 * Filter the nickname map to only include entries whose canonical name
 * appears in the provided decklist card names.
 */
export function filterNicknamesForDecklists(
  decklistCardNames: readonly string[],
): readonly CardNicknameEntry[] {
  const nameSet = new Set(decklistCardNames.map((n) => n.toLowerCase()));
  return CARD_NICKNAMES.filter((entry) =>
    nameSet.has(entry.canonicalName.toLowerCase()),
  );
}

/**
 * Format filtered nicknames as structured text for LLM context injection.
 */
export function formatNicknamesForContext(
  entries: readonly CardNicknameEntry[],
): string {
  if (entries.length === 0) return "";

  const lines = ["## Card Nicknames\n"];
  lines.push("Commentary often uses shortened card names. Here are the cards in this match and their known nicknames:\n");

  for (const entry of entries) {
    lines.push(`- **${entry.canonicalName}**: ${entry.nicknames.join(", ")}`);
  }

  return lines.join("\n");
}
