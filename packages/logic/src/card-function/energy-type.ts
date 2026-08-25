/**
 * Energy-type vocabulary normalization for card-function search.
 *
 * A Pokémon's `types` and an attack's `cost` share one canonical vocabulary —
 * the 11 TCG energy names. Queries use colloquial alternates of the *same* TCG
 * type ("dark", "electric", "steel"), so this module maps them to canonical
 * lowercase names. It deliberately does NOT map Pokémon-game-type names onto
 * TCG types ("ice"→"water", "rock"→"fighting") — those are lossy and would
 * surface cards the user didn't mean.
 */

const TYPE_ALIASES: ReadonlyMap<string, string> = new Map([
  ["grass", "grass"],
  ["leaf", "grass"],
  ["plant", "grass"],
  ["fire", "fire"],
  ["water", "water"],
  ["lightning", "lightning"],
  ["electric", "lightning"],
  ["psychic", "psychic"],
  ["fighting", "fighting"],
  ["darkness", "darkness"],
  ["dark", "darkness"],
  ["metal", "metal"],
  ["steel", "metal"],
  ["fairy", "fairy"],
  ["dragon", "dragon"],
  ["colorless", "colorless"],
  ["colourless", "colorless"],
  ["normal", "colorless"],
]);

/**
 * Map a raw type/energy word to its canonical lowercase name, or `undefined`
 * when the word is not a recognized TCG type (including game-type names like
 * "ice" or "rock", which have no direct TCG equivalent).
 */
export function normalizeEnergyType(raw: string | null | undefined): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  return TYPE_ALIASES.get(raw.toLowerCase().trim());
}
