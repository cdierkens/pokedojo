import type { GlossaryTerm, SourceRef } from "@pokedojo/types";

export interface KnownTerm {
  name: string;
  category: string;
  aliases: string[];
}

export const KNOWN_TERMS: KnownTerm[] = [
  { name: "Sequencing", category: "Game State", aliases: ["turn order", "sequence"] },
  { name: "Prize Mapping", category: "Strategy", aliases: ["prize map", "prize race"] },
  { name: "Uptrading", category: "Prize Exchange", aliases: ["uptrade", "up trade"] },
  { name: "Check-Step KO", category: "Game State", aliases: ["check step ko", "checkstep ko"] },
  { name: "Fail Search", category: "Strategy", aliases: ["fail searching", "search fail"] },
  { name: "Slot Conflict", category: "Game State", aliases: ["slot confliction", "bench conflict"] },
  { name: "Board State", category: "Game State", aliases: ["game state", "field state"] },
  { name: "Thinning", category: "Strategy", aliases: ["deck thinning"] },
  { name: "Liability", category: "Strategy", aliases: ["liabilities", "dead card", "dead cards"] },
  { name: "Pivot", category: "Strategy", aliases: ["pivoting", "switch strategy"] },
];

export function extractTerms(text: string): Map<string, number> {
  const counts = new Map<string, number>();

  for (const term of KNOWN_TERMS) {
    // Sort patterns longest-first to avoid shorter patterns matching inside longer ones
    const patterns = [term.name, ...term.aliases].sort((a, b) => b.length - a.length);
    const combinedPattern = patterns.map((p) => escapeRegex(p)).join("|");
    const regex = new RegExp(`\\b(?:${combinedPattern})\\b`, "gi");
    const matches = text.match(regex);
    if (matches) {
      counts.set(term.name, matches.length);
    }
  }

  return counts;
}

export function termsToGlossaryEntries(
  termCounts: Map<string, number>,
  sourceRef: SourceRef,
): Partial<GlossaryTerm>[] {
  const entries: Partial<GlossaryTerm>[] = [];

  for (const [name, frequency] of termCounts) {
    const knownTerm = KNOWN_TERMS.find((t) => t.name === name);
    entries.push({
      id: slugify(name),
      name,
      category: knownTerm?.category ?? "Uncategorized",
      aliases: knownTerm?.aliases ?? [],
      related: [],
      definition: "",
      frequency,
      sourceRefs: [sourceRef],
      examples: [],
      weight: 0,
    });
  }

  return entries;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function slugify(str: string): string {
  return str.toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "");
}
