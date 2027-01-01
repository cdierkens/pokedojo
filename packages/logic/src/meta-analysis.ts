/**
 * Pure functions for meta analysis. Consumed by
 * `analyze-meta-for-katas.ts` (which handles BQ/Firestore I/O) and unit-tested
 * in `meta-analysis.test.ts`.
 *
 * Vocabulary:
 * - Decklist: one tournament entry (archetype + 60 card entries)
 * - Tier-1: top-N archetypes by count of decklists
 * - Universal staple: card appearing in >= threshold fraction of tier-1 decklists
 * - Tech piece: 1-2 copy card, non-signature for its archetype, appearing in
 *   >= threshold fraction of that archetype's lists. Cross-archetype relevance
 *   = number of archetypes in which the card is a tech piece.
 */

export interface ArchetypeProfile {
  archetype: string;
  signatureCards: { name: string }[];
}

export interface ArchetypeSummary {
  archetype: string;
  count: number;
  topPlacements: number[];
}

export interface DeckCard {
  category: "energy" | "pokemon" | "trainer";
  count: number;
  name: string;
}

export interface Decklist {
  archetype: string;
  cards: DeckCard[];
  daysAgo?: number;
  eventType?: string;
  placement?: null | number;
  tournamentName?: string;
  /** Numeric variant id assigned by Limitless. Null when the list was not sub-classified. */
  variantId?: null | number;
  /**
   * Fine-grained variant label from Limitless (e.g. "Dragapult Dusknoir").
   * Falls back to `archetype` when Limitless has not sub-classified the list,
   * so consumers can filter on this field uniformly.
   */
  variantName?: string;
}

export interface ReportInput {
  archetypes: ArchetypeSummary[];
  generatedAt: string;
  latestIngest: string;
  profiles: ArchetypeProfile[];
  since: number;
  staples: StapleEntry[];
  techPieces: TechEntry[];
  totalDecklists: number;
  tournamentCount: number;
}

export interface StapleEntry {
  cardName: string;
  category: DeckCard["category"];
  presenceRate: number;
  tier1Count: number;
}

// ---------------------------------------------------------------------------
// Archetype ranking
// ---------------------------------------------------------------------------

export interface StaplesOpts {
  threshold: number;
  tier1Size: number;
}

// ---------------------------------------------------------------------------
// Universal staples
// ---------------------------------------------------------------------------

export interface TechEntry {
  cardName: string;
  crossArchetypeCount: number;
  perArchetype: { archetype: string; inclusion: number }[];
}

export interface TechOpts {
  maxCopies: number;
  minCopies: number;
  minInclusion: number;
}

// ---------------------------------------------------------------------------
// Tech pieces
// ---------------------------------------------------------------------------

export function computeTechPieces(
  decklists: Decklist[],
  profiles: ArchetypeProfile[],
  opts: TechOpts,
): TechEntry[] {
  const signatureByArchetype = new Map<string, Set<string>>();
  for (const p of profiles) {
    signatureByArchetype.set(p.archetype, new Set(p.signatureCards.map((c) => c.name)));
  }

  const byArch = new Map<string, Decklist[]>();
  for (const d of decklists) {
    const list = byArch.get(d.archetype) ?? [];
    list.push(d);
    byArch.set(d.archetype, list);
  }

  const techByCard = new Map<string, { archetype: string; inclusion: number }[]>();
  for (const [archetype, lists] of byArch) {
    const signatures = signatureByArchetype.get(archetype) ?? new Set<string>();
    const cardCounts = new Map<string, number>();
    for (const deck of lists) {
      const seen = new Set<string>();
      for (const card of deck.cards) {
        if (card.count < opts.minCopies || card.count > opts.maxCopies) continue;
        if (signatures.has(card.name)) continue;
        if (seen.has(card.name)) continue;
        seen.add(card.name);
        cardCounts.set(card.name, (cardCounts.get(card.name) ?? 0) + 1);
      }
    }
    for (const [name, count] of cardCounts) {
      const inclusion = count / lists.length;
      if (inclusion >= opts.minInclusion) {
        const arr = techByCard.get(name) ?? [];
        arr.push({ archetype, inclusion });
        techByCard.set(name, arr);
      }
    }
  }

  const entries: TechEntry[] = [];
  for (const [cardName, perArchetype] of techByCard) {
    perArchetype.sort((a, b) => b.inclusion - a.inclusion);
    entries.push({
      cardName,
      crossArchetypeCount: perArchetype.length,
      perArchetype,
    });
  }
  entries.sort((a, b) => {
    if (b.crossArchetypeCount !== a.crossArchetypeCount) {
      return b.crossArchetypeCount - a.crossArchetypeCount;
    }
    const aAvg = a.perArchetype.reduce((s, p) => s + p.inclusion, 0) / a.perArchetype.length;
    const bAvg = b.perArchetype.reduce((s, p) => s + p.inclusion, 0) / b.perArchetype.length;
    return bAvg - aAvg;
  });
  return entries;
}

export function computeUniversalStaples(
  decklists: Decklist[],
  opts: StaplesOpts,
): StapleEntry[] {
  const ranked = rankArchetypes(decklists);
  const tier1Archetypes = new Set(ranked.slice(0, opts.tier1Size).map((r) => r.archetype));
  const tier1Decks = decklists.filter((d) => tier1Archetypes.has(d.archetype));
  if (tier1Decks.length === 0) return [];

  const presence = new Map<string, { category: DeckCard["category"]; count: number }>();
  for (const deck of tier1Decks) {
    const seen = new Set<string>();
    for (const card of deck.cards) {
      if (seen.has(card.name)) continue;
      seen.add(card.name);
      const prev = presence.get(card.name);
      presence.set(card.name, {
        category: prev?.category ?? card.category,
        count: (prev?.count ?? 0) + 1,
      });
    }
  }

  const entries: StapleEntry[] = [];
  for (const [cardName, { category, count }] of presence) {
    const presenceRate = count / tier1Decks.length;
    if (presenceRate >= opts.threshold) {
      entries.push({ cardName, category, presenceRate, tier1Count: count });
    }
  }
  entries.sort((a, b) => b.presenceRate - a.presenceRate);
  return entries;
}

// ---------------------------------------------------------------------------
// Markdown rendering
// ---------------------------------------------------------------------------

export function rankArchetypes(decklists: Decklist[]): ArchetypeSummary[] {
  const byArch = new Map<string, Decklist[]>();
  for (const d of decklists) {
    const list = byArch.get(d.archetype) ?? [];
    list.push(d);
    byArch.set(d.archetype, list);
  }
  const summaries: ArchetypeSummary[] = [];
  for (const [archetype, lists] of byArch) {
    const placements = lists
      .map((l) => l.placement)
      .filter((p): p is number => typeof p === "number")
      .sort((a, b) => a - b)
      .slice(0, 3);
    summaries.push({ archetype, count: lists.length, topPlacements: placements });
  }
  summaries.sort((a, b) => b.count - a.count);
  return summaries;
}

// ---------------------------------------------------------------------------
// Prestige-weighted ranking
// ---------------------------------------------------------------------------

export const DEFAULT_EVENT_WEIGHTS: Record<string, number> = {
  international: 5,
  regional: 1,
  special: 0.5,
  worlds: 10,
};

export const DEFAULT_UNKNOWN_EVENT_WEIGHT = 0.5;

export const DEFAULT_PLACEMENT_BUCKETS: readonly { limit: number; weight: number }[] = [
  { limit: 1, weight: 1 },
  { limit: 4, weight: 0.8 },
  { limit: 8, weight: 0.6 },
  { limit: 32, weight: 0.4 },
];
export const DEFAULT_PLACEMENT_FALLBACK_WEIGHT = 0.2;

export const DEFAULT_RECENCY_HALFLIFE_DAYS = 30;

export interface CardIncluder {
  copies: number;
  placement: null | number;
  tournamentName?: string;
}

export interface CardInclusionSummary {
  avgCopiesAll: number;
  avgCopiesUsers: number;
  cardName: string;
  includers: CardIncluder[];
  listsIncluding: number;
  totalLists: number;
}

/**
 * Enumerate distinct variantName values in a cohort of decklists with counts
 * and placement-distribution summaries. Used by `pnpm ops meta variants` to
 * sanity-check a cohort before running card-inclusion queries.
 */
export interface VariantSummary {
  bestPlacement: null | number;
  count: number;
  variantName: string;
}

export interface WeightedArchetypeSummary extends ArchetypeSummary {
  score: number;
}

export interface WeightingOpts {
  eventWeights?: Record<string, number>;
  placementBuckets?: readonly { limit: number; weight: number }[];
  placementFallbackWeight?: number;
  recencyHalflifeDays?: number;
  unknownEventWeight?: number;
}

/**
 * Compute inclusion statistics for a single card name across a cohort of
 * decklists. Card name match is exact (case-insensitive) — no fuzzy matching
 * so that "Rare Candy" doesn't accidentally match "Rare Candy Machine".
 */
export function computeCardInclusion(
  decks: readonly Decklist[],
  cardName: string,
): CardInclusionSummary {
  const needle = cardName.toLowerCase();
  const includers: CardIncluder[] = [];
  let totalCopiesAll = 0;
  let totalCopiesUsers = 0;
  for (const d of decks) {
    const hit = d.cards.find((c) => c.name.toLowerCase() === needle);
    const copies = hit?.count ?? 0;
    totalCopiesAll += copies;
    if (copies > 0) {
      totalCopiesUsers += copies;
      includers.push({
        copies,
        placement: d.placement ?? null,
        tournamentName: d.tournamentName,
      });
    }
  }
  includers.sort((a, b) => (a.placement ?? Infinity) - (b.placement ?? Infinity));
  return {
    avgCopiesAll: decks.length === 0 ? 0 : totalCopiesAll / decks.length,
    avgCopiesUsers: includers.length === 0 ? 0 : totalCopiesUsers / includers.length,
    cardName,
    includers,
    listsIncluding: includers.length,
    totalLists: decks.length,
  };
}

// ---------------------------------------------------------------------------
// Cohort filters + card-inclusion analysis
// ---------------------------------------------------------------------------

/**
 * Filter decklists to those whose Pokémon lineup contains ALL of the required
 * card names (AND-semantics, case-insensitive substring match on card name).
 * Used as the escape hatch for cohorts Limitless has not sub-classified.
 */
export function filterByRequiredPokemon(
  decks: readonly Decklist[],
  required: readonly string[],
): Decklist[] {
  if (required.length === 0) return [...decks];
  const needles = required.map((r) => r.toLowerCase());
  return decks.filter((d) => {
    const pokemonNames = d.cards
      .filter((c) => c.category === "pokemon")
      .map((c) => c.name.toLowerCase());
    return needles.every((n) => pokemonNames.some((name) => name.includes(n)));
  });
}

/**
 * Filter decklists to those whose fine-grained Limitless variant matches
 * `variantName` exactly (case-insensitive). Prefer this over archetype
 * substring matching when Limitless has sub-classified the cohort.
 */
export function filterByVariant(
  decks: readonly Decklist[],
  variantName: string,
): Decklist[] {
  const needle = variantName.toLowerCase();
  return decks.filter((d) => (d.variantName ?? d.archetype).toLowerCase() === needle);
}

export function rankArchetypesWeighted(
  decklists: Decklist[],
  opts: WeightingOpts = {},
): WeightedArchetypeSummary[] {
  const eventWeights = opts.eventWeights ?? DEFAULT_EVENT_WEIGHTS;
  const unknownEventWeight = opts.unknownEventWeight ?? DEFAULT_UNKNOWN_EVENT_WEIGHT;
  const buckets = opts.placementBuckets ?? DEFAULT_PLACEMENT_BUCKETS;
  const fallback = opts.placementFallbackWeight ?? DEFAULT_PLACEMENT_FALLBACK_WEIGHT;
  const halflife = opts.recencyHalflifeDays ?? DEFAULT_RECENCY_HALFLIFE_DAYS;

  const scores = new Map<string, number>();
  const base = rankArchetypes(decklists);

  for (const d of decklists) {
    const eventW =
      typeof d.eventType === "string" && d.eventType in eventWeights
        ? eventWeights[d.eventType]
        : unknownEventWeight;
    const placeW = placementWeight(d.placement, buckets, fallback);
    const recW = recencyWeight(d.daysAgo, halflife);
    const contrib = eventW * placeW * recW;
    scores.set(d.archetype, (scores.get(d.archetype) ?? 0) + contrib);
  }

  const summaries: WeightedArchetypeSummary[] = base.map((s) => ({
    ...s,
    score: scores.get(s.archetype) ?? 0,
  }));
  summaries.sort((a, b) => b.score - a.score);
  return summaries;
}

export function renderReport(input: ReportInput): string {
  const lines: string[] = [];
  lines.push(`# Meta Katas — Analysis Report`);
  lines.push("");
  lines.push(`Generated: ${input.generatedAt}`);
  lines.push(`Window: last ${input.since} days`);
  lines.push(`Latest ingest: ${input.latestIngest}`);
  lines.push("");
  lines.push(`## Coverage`);
  lines.push("");
  lines.push(`- **${input.totalDecklists.toLocaleString()}** decklists`);
  lines.push(`- **${input.tournamentCount}** tournaments`);
  lines.push(`- **${input.archetypes.length}** distinct archetypes`);
  lines.push(`- **${input.profiles.length}** archetype profiles in Firestore`);
  lines.push("");

  lines.push(`## Top Archetypes (tier-1)`);
  lines.push("");
  lines.push(`| Rank | Archetype | Decklists | Top 3 placements |`);
  lines.push(`| ---: | :--- | ---: | :--- |`);
  input.archetypes.slice(0, 15).forEach((a, i) => {
    const places = a.topPlacements.length === 0 ? "—" : a.topPlacements.join(", ");
    lines.push(`| ${i + 1} | ${a.archetype} | ${a.count} | ${places} |`);
  });
  lines.push("");

  lines.push(`## Universal Staples`);
  lines.push("");
  lines.push(`Cards appearing in ≥ threshold of tier-1 decklists.`);
  lines.push("");
  lines.push(`| Card | Category | Presence | Tier-1 count |`);
  lines.push(`| :--- | :--- | ---: | ---: |`);
  for (const s of input.staples) {
    lines.push(
      `| ${s.cardName} | ${s.category} | ${(s.presenceRate * 100).toFixed(1)}% | ${s.tier1Count} |`,
    );
  }
  lines.push("");

  lines.push(`## Tech Pieces (cross-archetype)`);
  lines.push("");
  lines.push(`1–2 copy, non-signature cards appearing across multiple archetypes.`);
  lines.push("");
  lines.push(`| Card | # archetypes | Where it shows up |`);
  lines.push(`| :--- | ---: | :--- |`);
  for (const t of input.techPieces.slice(0, 40)) {
    const where = t.perArchetype
      .slice(0, 5)
      .map((p) => `${p.archetype} (${(p.inclusion * 100).toFixed(0)}%)`)
      .join("; ");
    lines.push(`| ${t.cardName} | ${t.crossArchetypeCount} | ${where} |`);
  }
  lines.push("");

  lines.push(`## Suggested Authoring Priority`);
  lines.push("");
  lines.push(`1. **Rules Katas (C3–C4):** author 10 total — not derived from this report.`);
  lines.push(`2. **Staple Katas (C5):** author 10 katas from the top of the Universal Staples table above.`);
  lines.push(
    `3. **Tech Katas (C6):** author 10 katas from the top of the Tech Pieces table — prioritize the ones spanning the most tier-1 archetypes.`,
  );
  lines.push(
    `4. **Archetype Signature Katas (C7):** author 20 katas — 2 per top-10 archetype using each profile's \`signatureCards\`.`,
  );
  lines.push("");

  return lines.join("\n");
}

export function summarizeVariants(decks: readonly Decklist[]): VariantSummary[] {
  const buckets = new Map<string, { best: null | number; count: number }>();
  for (const d of decks) {
    const key = d.variantName ?? d.archetype;
    const b = buckets.get(key) ?? { best: null, count: 0 };
    b.count += 1;
    if (typeof d.placement === "number") {
      if (b.best === null || d.placement < b.best) b.best = d.placement;
    }
    buckets.set(key, b);
  }
  return [...buckets.entries()]
    .map(([variantName, { best, count }]) => ({ bestPlacement: best, count, variantName }))
    .sort((a, b) => b.count - a.count);
}

function placementWeight(
  placement: null | number | undefined,
  buckets: readonly { limit: number; weight: number }[],
  fallback: number,
): number {
  if (typeof placement !== "number") return fallback;
  for (const bucket of buckets) {
    if (placement <= bucket.limit) return bucket.weight;
  }
  return fallback;
}

function recencyWeight(daysAgo: number | undefined, halflifeDays: number): number {
  if (typeof daysAgo !== "number" || daysAgo <= 0) return 1;
  return Math.pow(0.5, daysAgo / halflifeDays);
}
