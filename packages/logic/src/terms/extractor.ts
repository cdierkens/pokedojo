import type { GlossaryTerm, SourceRef } from "@pokedojo/types";

export interface KnownTerm {
  aliases: string[];
  category: string;
  name: string;
}

export const KNOWN_TERMS: KnownTerm[] = [
  { aliases: ["turn order", "sequence"], category: "Game State", name: "Sequencing" },
  { aliases: ["prize map", "prize race"], category: "Strategy", name: "Prize Mapping" },
  { aliases: ["uptrade", "up trade"], category: "Prize Exchange", name: "Uptrading" },
  { aliases: ["check step ko", "checkstep ko"], category: "Game State", name: "Check-Step KO" },
  { aliases: ["fail searching", "search fail"], category: "Strategy", name: "Fail Search" },
  { aliases: ["slot confliction", "bench conflict"], category: "Game State", name: "Slot Conflict" },
  { aliases: ["game state", "field state"], category: "Game State", name: "Board State" },
  { aliases: ["deck thinning"], category: "Strategy", name: "Thinning" },
  { aliases: ["liabilities", "dead card", "dead cards"], category: "Strategy", name: "Liability" },
  { aliases: ["pivoting", "switch strategy"], category: "Strategy", name: "Pivot" },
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
      aliases: knownTerm?.aliases ?? [],
      category: knownTerm?.category ?? "Uncategorized",
      definition: "",
      examples: [],
      frequency,
      id: slugify(name),
      name,
      related: [],
      sourceRefs: [sourceRef],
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
