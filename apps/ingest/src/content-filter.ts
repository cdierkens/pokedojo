/**
 * Centralized content topic filter.
 *
 * Determines whether an item title is on-topic for the competitive Pokémon TCG
 * newsletter. Blocks content about other card games (Pocket, Digimon, etc.)
 * while allowing TCG Live (the digital client for the physical card game).
 */

export interface TopicFilterResult {
  readonly pass: boolean;
  readonly reason?: string;
}

// Allowlist patterns — checked first, override blocklist matches
const ALLOW_PATTERNS: readonly RegExp[] = [
  /\btcg\s+live\b/i,
  /\bptcgo\b/i,
  /\bpokemon\s+tcg\s+online\b/i,
];

// Blocklist patterns — word-boundary matched, case-insensitive
const BLOCK_ENTRIES: readonly { readonly pattern: RegExp; readonly term: string }[] = [
  { pattern: /\bpocket\b/i, term: "pocket" },
  { pattern: /\bdigimon\b/i, term: "digimon" },
  { pattern: /\byu-gi-oh\b/i, term: "yu-gi-oh" },
  { pattern: /\byugioh\b/i, term: "yugioh" },
  { pattern: /\bmtg\b/i, term: "mtg" },
  { pattern: /\bmagic the gathering\b/i, term: "magic the gathering" },
  { pattern: /\bmagic:\s*the gathering\b/i, term: "magic the gathering" },
  { pattern: /\bhearthstone\b/i, term: "hearthstone" },
  { pattern: /\bone piece\b/i, term: "one piece" },
  { pattern: /\bflesh and blood\b/i, term: "flesh and blood" },
  { pattern: /\blorcana\b/i, term: "lorcana" },
  { pattern: /\bvanguard\b/i, term: "vanguard" },
];

/**
 * Check whether a title is on-topic for the competitive Pokémon TCG newsletter.
 *
 * Returns `{ pass: true }` if the title is acceptable, or
 * `{ pass: false, reason }` if it matches a known off-topic game.
 */
export function isOnTopic(title: string): TopicFilterResult {
  const normalized = title.toLowerCase();

  // 1. Allowlist override — if any allowlist pattern matches, always pass
  for (const allow of ALLOW_PATTERNS) {
    if (allow.test(normalized)) {
      return { pass: true };
    }
  }

  // 2. Blocklist check
  for (const entry of BLOCK_ENTRIES) {
    if (entry.pattern.test(normalized)) {
      return { pass: false, reason: `matched blocklist term: ${entry.term}` };
    }
  }

  // 3. Default: pass
  return { pass: true };
}
