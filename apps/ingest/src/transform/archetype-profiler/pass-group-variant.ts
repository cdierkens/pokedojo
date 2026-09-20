/**
 * Pass 2: Group by variant, compute profile.
 *
 * Groups WeightedDecklistItem[] by variant_name (falls back to archetype),
 * computes core cards, signature cards, and variable cards per archetype.
 * Output: ArchetypeProfile[] → Firestore sink.
 */
import { Effect, Schema } from "effect";

import type { Pass, PassContext } from "../types.js";
import type { ArchetypeProfile, WeightedDecklistItem } from "./types.js";

import { PassExecutionError } from "../errors.js";
import { DEFAULTS } from "./params.js";

const CARD_CATEGORY: Record<string, "energy" | "pokemon" | "trainer"> = {
  energy: "energy",
  pokemon: "pokemon",
  trainer: "trainer",
};

const PREFIX_WORDS = new Set([
  "ancient", "basic", "cornerstone", "cynthia's", "future", "hearthflame", "lillie's",
  "marnie's", "mask", "mega", "n's", "raging",
  "rocket's", "teal", "team", "wellspring",
]);

const ProfileCardSchema = Schema.Struct({
  avgCopies: Schema.Number,
  category: Schema.Literal("energy", "pokemon", "trainer"),
  name: Schema.String,
  weightedInclusion: Schema.Number,
});

const VariableCardSchema = Schema.Struct({
  avgCopies: Schema.Number,
  inclusion: Schema.Number,
  name: Schema.String,
});

const ArchetypeProfileSchema = Schema.Struct({
  archetype: Schema.String,
  coreCards: Schema.Array(ProfileCardSchema),
  formatWindow: Schema.String,
  lastUpdated: Schema.String,
  parentArchetype: Schema.String,
  sampleSize: Schema.optional(Schema.Number),
  signatureCards: Schema.Array(Schema.String),
  tierBreakdown: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Number })),
  totalWeightedLists: Schema.Number,
  variableCards: Schema.Array(VariableCardSchema),
  variantName: Schema.String,
});

function buildTierBreakdown(items: readonly WeightedDecklistItem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const tier = item.eventTier ?? "official";
    counts[tier] = (counts[tier] ?? 0) + 1;
  }
  return counts;
}

function deriveParentArchetype(variantName: string, coarseArchetype: string): string {
  if (variantName === coarseArchetype) return coarseArchetype;
  const words = variantName.split(/\s+/);
  for (let i = words.length; i > 0; i--) {
    const candidate = words.slice(0, i).join(" ");
    if (coarseArchetype.toLowerCase().includes(candidate.toLowerCase())) return coarseArchetype;
  }
  return coarseArchetype;
}

function deriveSignatureCards(archetype: string, coreCards: readonly { category: string; name: string }[]): string[] {
  const tokens = tokenizeArchetypeName(archetype);
  const corePokemon = coreCards.filter((c) => c.category === "pokemon");
  return corePokemon
    .filter((pokemon) =>
      tokens.some((token) => pokemon.name.toLowerCase().includes(token.toLowerCase())),
    )
    .map((p) => p.name);
}

function tokenizeArchetypeName(archetype: string): string[] {
  const cleaned = archetype.replace(/\bBox\b/gi, "").trim();
  const words = cleaned.split(/\s+/).filter((w) => w.length > 0);
  const tokens: string[] = [];
  for (let i = 0; i < words.length - 1; i++) {
    tokens.push(`${words[i]} ${words[i + 1]}`);
  }
  for (const word of words) {
    if (!PREFIX_WORDS.has(word.toLowerCase())) {
      tokens.push(word);
    }
  }
  return tokens;
}

export const groupVariantPass: Pass<WeightedDecklistItem, ArchetypeProfile> = {
  execute: (input: readonly WeightedDecklistItem[], ctx: PassContext) =>
    Effect.gen(function* () {
      const coreThreshold = typeof ctx.params.coreThreshold === "number" ? ctx.params.coreThreshold : DEFAULTS.coreThreshold;
      const minDistinctLists = typeof ctx.params.minDistinctLists === "number" ? ctx.params.minDistinctLists : DEFAULTS.minDistinctLists;
      const now = new Date().toISOString();

      const groups = new Map<string, { archetype: string; coarseArchetype: string; items: WeightedDecklistItem[]; }>();
      for (const item of input) {
        const label = item.variantName || item.archetype;
        const key = label.toLowerCase().replace(/\s+/g, "-");
        const existing = groups.get(key);
        if (existing) {
          existing.items.push(item);
        } else {
          groups.set(key, { archetype: label, coarseArchetype: item.archetype, items: [item] });
        }
      }

      yield* Effect.logInfo(`Group-variant: processing ${groups.size} archetypes`);

      const profiles: ArchetypeProfile[] = [];
      for (const [, { archetype, coarseArchetype, items }] of groups) {
        const totalWeightedLists = items.reduce((sum, i) => sum + i.weight, 0);
        const distinctItemsById = new Map<string, WeightedDecklistItem>();
        for (const item of items) {
          if (!distinctItemsById.has(item.sourceItemId)) {
            distinctItemsById.set(item.sourceItemId, item);
          }
        }
        const sampleSize = distinctItemsById.size;
        if (sampleSize < minDistinctLists) {
          yield* Effect.logDebug(
            `Dropping "${archetype}": sampleSize=${String(sampleSize)} < ${String(minDistinctLists)}`,
          );
          continue;
        }
        const tierBreakdown = buildTierBreakdown([...distinctItemsById.values()]);

        const cardStats = new Map<string, { category: string; deckCount: number; totalCopies: number; weightedPresence: number; }>();
        for (const item of items) {
          for (const card of item.cards) {
            const existing = cardStats.get(card.name);
            if (existing) {
              existing.weightedPresence += item.weight;
              existing.totalCopies += card.count;
              existing.deckCount += 1;
            } else {
              cardStats.set(card.name, {
                category: card.category,
                deckCount: 1,
                totalCopies: card.count,
                weightedPresence: item.weight,
              });
            }
          }
        }

        const coreCards = Array.from(cardStats.entries())
          .map(([name, stats]) => ({
            avgCopies: stats.totalCopies / stats.deckCount,
            category: CARD_CATEGORY[stats.category] ?? "trainer",
            name,
            weightedInclusion: stats.weightedPresence / totalWeightedLists,
          }))
          .filter((c) => c.weightedInclusion >= coreThreshold)
          .sort((a, b) => b.weightedInclusion - a.weightedInclusion);

        const variableCards = Array.from(cardStats.entries())
          .filter(([, stats]) => {
            const inclusion = stats.weightedPresence / totalWeightedLists;
            return inclusion >= 0.10 && inclusion < coreThreshold;
          })
          .map(([name, stats]) => ({
            avgCopies: stats.totalCopies / stats.deckCount,
            inclusion: stats.weightedPresence / totalWeightedLists,
            name,
          }))
          .sort((a, b) => b.inclusion - a.inclusion);

        const signatureCards = deriveSignatureCards(archetype, coreCards);
        const parentArchetype = deriveParentArchetype(archetype, coarseArchetype);
        const formatWindow =
          items.length > 0
            ? `${items.reduce((min, i) => (i.tournamentDate < min ? i.tournamentDate : min), items[0].tournamentDate)}/${now.slice(0, 10)}`
            : `unknown/${now.slice(0, 10)}`;

        profiles.push({
          archetype,
          coreCards,
          formatWindow,
          lastUpdated: now,
          parentArchetype,
          sampleSize,
          signatureCards,
          tierBreakdown,
          totalWeightedLists,
          variableCards,
          variantName: archetype,
        });
      }

      yield* Effect.logInfo(`Group-variant complete: ${profiles.length} archetype profiles`);

      return profiles;
    }).pipe(
      Effect.mapError((cause) =>
        new PassExecutionError({
          cause,
          message: `Group-variant pass failed: ${String(cause)}`,
          pass: "group-variant",
        }),
      ),
    ),

  name: "group-variant",
  outputSchema: ArchetypeProfileSchema,
};
