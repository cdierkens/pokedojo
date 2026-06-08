/**
 * Basil Role Audit — generic deck health check (no archetype match needed).
 *
 * Checks deck composition against Basil's generic benchmarks for
 * draw supporters, search items, gust effects, and recovery.
 */
import type { ParsedDecklist } from "../decklist/types.js";

export interface BasilAuditResult {
  readonly drawSupporters: BasilCategory;
  readonly gustEffects: BasilCategory;
  readonly overall: "good" | "needs-work" | "warning";
  readonly recoveryCards: BasilCategory;
  readonly searchItems: BasilCategory;
}

export interface BasilCategory {
  readonly benchmark: string;
  readonly count: number;
  readonly found: readonly string[];
  readonly status: "good" | "low" | "none";
}

// Common draw supporters in current format
const DRAW_SUPPORTERS = [
  "Professor's Research", "Iono", "Judge", "N's Determination",
  "Cynthia's Ambition", "Colress's Tenacity",
  "Irida", "Melony", "Arven",
];

// Common search/consistency items
const SEARCH_ITEMS = [
  "Nest Ball", "Ultra Ball", "Level Ball", "Quick Ball",
  "Buddy-Buddy Poffin", "Pokégear 3.0", "Battle VIP Pass",
  "Hisuian Heavy Ball", "Fog Crystal",
];

// Gust/boss effects
const GUST_EFFECTS = [
  "Boss's Orders", "Counter Catcher", "Prime Catcher",
  "Escape Rope", "Cross Switcher",
];

// Recovery cards
const RECOVERY_CARDS = [
  "Super Rod", "Pal Pad", "Rescue Board",
  "Night Stretcher", "Luminous Energy",
];

/**
 * Run a generic Basil role audit — useful when no archetype match is found.
 */
export function basilAudit(decklist: ParsedDecklist): BasilAuditResult {
  const allCards = new Map<string, number>();
  for (const section of decklist.sections) {
    for (const entry of section.entries) {
      allCards.set(entry.name, (allCards.get(entry.name) ?? 0) + entry.count);
    }
  }

  const drawSupporters = categorize(allCards, DRAW_SUPPORTERS, "8-12 draw supporters", 8);
  const searchItems = categorize(allCards, SEARCH_ITEMS, "4-8 search/consistency items", 4);
  const gustEffects = categorize(allCards, GUST_EFFECTS, "2-4 gust effects", 2);
  const recoveryCards = categorize(allCards, RECOVERY_CARDS, "1-3 recovery cards", 1);

  const statuses = [drawSupporters.status, searchItems.status, gustEffects.status, recoveryCards.status];
  const noneCount = statuses.filter((s) => s === "none").length;
  const lowCount = statuses.filter((s) => s === "low").length;

  let overall: "good" | "needs-work" | "warning";
  if (noneCount >= 2) {
    overall = "warning";
  } else if (noneCount >= 1 || lowCount >= 2) {
    overall = "needs-work";
  } else {
    overall = "good";
  }

  return { drawSupporters, gustEffects, overall, recoveryCards, searchItems };
}

function categorize(
  cards: Map<string, number>,
  knownCards: readonly string[],
  benchmark: string,
  minGood: number,
): BasilCategory {
  const found: string[] = [];
  let count = 0;

  for (const name of knownCards) {
    const copies = cards.get(name);
    if (copies) {
      found.push(name);
      count += copies;
    }
  }

  let status: "good" | "low" | "none";
  if (count === 0) {
    status = "none";
  } else if (count < minGood) {
    status = "low";
  } else {
    status = "good";
  }

  return { benchmark, count, found, status };
}
