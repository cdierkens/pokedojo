/**
 * Energy-type vocabulary normalization for card-function search.
 *
 * A Pokémon's `types` and an attack's `cost` share one canonical vocabulary —
 * the 11 TCG energy names. Queries use colloquial alternates, so this module
 * maps them to canonical lowercase names.
 *
 * Scope: only *unambiguous 1:1 renames* of the same TCG type are accepted
 * ("dark"→Darkness, "electric"→Lightning, "steel"→Metal, "normal"→Colorless).
 * Lossy folds of *distinct* Pokémon-game types onto a TCG type are NOT
 * ("ice"→Water, "rock"→Fighting, "ghost"→Psychic/Darkness) — those would
 * surface cards the user didn't mean.
 */

const TYPE_ALIASES: ReadonlyMap<string, string> = new Map([
  ["colorless", "colorless"],
  ["colourless", "colorless"],
  ["dark", "darkness"],
  ["darkness", "darkness"],
  ["dragon", "dragon"],
  ["electric", "lightning"],
  ["fairy", "fairy"],
  ["fighting", "fighting"],
  ["fire", "fire"],
  ["grass", "grass"],
  ["leaf", "grass"],
  ["lightning", "lightning"],
  ["metal", "metal"],
  ["normal", "colorless"],
  ["plant", "grass"],
  ["psychic", "psychic"],
  ["steel", "metal"],
  ["water", "water"],
]);

/**
 * Map a raw type/energy word to its canonical lowercase name, or `undefined`
 * when the word is not a recognized TCG type (including game-type names like
 * "ice" or "rock", which have no direct TCG equivalent).
 */
export function normalizeEnergyType(raw: null | string | undefined): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  return TYPE_ALIASES.get(raw.toLowerCase().trim());
}

const ALIAS_ALTERNATION = [...TYPE_ALIASES.keys()].sort((a, b) => b.length - a.length).join("|");

/**
 * The "X energy attack" patterns — a type word adjacent to both "energy" and
 * "attack". These are the only phrases deterministically treated as an attack
 * *cost*; a bare type word ("dark pokemon") or a bare "X energy" ("accelerate
 * water energy") is not.
 */
const ATTACK_ENERGY_PATTERNS: readonly RegExp[] = [
  new RegExp(`\\b(${ALIAS_ALTERNATION})\\s+energy\\s+attack\\b`, "i"),
  new RegExp(`\\battack\\b\\s+(?:that\\s+(?:costs|needs|uses|requires)|costing|for|using|with)\\s+(${ALIAS_ALTERNATION})\\s+energy\\b`, "i"),
];

/**
 * The "X pokemon" / "X-type" pattern — a type word asserting the Pokémon's OWN
 * type, distinct from an attack cost ("X energy attack").
 */
const TYPE_CLAIM_PATTERN = new RegExp(
  `\\b(${ALIAS_ALTERNATION})(?:-type(?:\\s+pok[eé]mon)?|\\s+type|\\s+pok[eé]mon)\\b`,
  "i",
);

/**
 * Every word that means `canonical` — its own name plus its colloquial aliases.
 * Derived from `TYPE_ALIASES`, so the two vocabularies cannot drift.
 */
export function energyTypeWords(canonical: string): readonly string[] {
  const words: string[] = [];
  for (const [alias, target] of TYPE_ALIASES) {
    if (target === canonical) words.push(alias);
  }
  return words;
}

/**
 * Detect an explicitly-named attack energy cost ("water energy attack",
 * "attack that costs lightning energy") and return the canonical type name.
 * Returns `undefined` when the query doesn't name an attack's energy cost.
 */
export function extractExplicitAttackEnergy(text: string): string | undefined {
  for (const pattern of ATTACK_ENERGY_PATTERNS) {
    const match = pattern.exec(text);
    if (match !== null) return normalizeEnergyType(match[1]);
  }
  return undefined;
}

/**
 * Detect an explicitly-asserted Pokémon type ("water pokemon", "water-type",
 * "dark type") and return the canonical type name. This is the Pokémon's own
 * type, not an attack's energy cost — "water energy attack" does NOT match.
 */
export function extractExplicitType(text: string): string | undefined {
  const match = TYPE_CLAIM_PATTERN.exec(text);
  if (match !== null) return normalizeEnergyType(match[1]);
  return undefined;
}

/**
 * Render the canonical energy names and their colloquial aliases for injection
 * into the parser prompt. Derived from `TYPE_ALIASES` so it cannot drift.
 */
export function renderTypeVocabularyPrompt(): string {
  const aliasesByCanonical = new Map<string, string[]>();
  for (const [alias, canonical] of TYPE_ALIASES) {
    if (alias === canonical) continue;
    const list = aliasesByCanonical.get(canonical) ?? [];
    list.push(alias);
    aliasesByCanonical.set(canonical, list);
  }
  const canonicals = [...new Set(TYPE_ALIASES.values())];
  return canonicals
    .map((canonical) => {
      const aliases = aliasesByCanonical.get(canonical) ?? [];
      return aliases.length > 0 ? `${canonical} (aliases: ${aliases.join(", ")})` : canonical;
    })
    .join(", ");
}

/** Remove the "X energy attack" phrase from free text so it doesn't pollute semantic search. */
export function stripAttackEnergyWords(text: string): string {
  let result = text;
  for (const pattern of ATTACK_ENERGY_PATTERNS) {
    result = result.replace(new RegExp(pattern.source, "gi"), " ");
  }
  return result.replace(/\s+/g, " ").trim();
}
