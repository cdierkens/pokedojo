const TYPES = [
  "darkness",
  "fighting",
  "fire",
  "grass",
  "lightning",
  "metal",
  "psychic",
  "water",
] as const;

const SYMBOLS = ["d", "f", "g", "l", "m", "p", "r", "w"] as const;

/** Normalized basic Energy card names accepted in registry and TCG Live forms. */
export const BASIC_ENERGY_NAMES: readonly string[] = [
  ...TYPES.map((type) => `basic ${type} energy`),
  ...SYMBOLS.map((symbol) => `basic {${symbol}} energy`),
  ...TYPES.map((type) => `${type} energy`),
];

const BASIC_ENERGY_SET: ReadonlySet<string> = new Set(BASIC_ENERGY_NAMES);

/** True for basic Energy cards, which are always legal and exempt from copy limits. */
export function isBasicEnergyName(name: string): boolean {
  return BASIC_ENERGY_SET.has(name.trim().toLowerCase());
}
