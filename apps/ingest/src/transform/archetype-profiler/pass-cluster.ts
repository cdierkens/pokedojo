/**
 * Pass 2: Cluster
 *
 * Takes weighted decklist items, groups by archetype, then per archetype:
 * 1. Identifies core cards (≥90% inclusion)
 * 2. Identifies signature cards (core Pokemon unique to this archetype)
 * 3. Identifies variable cards (15-85% inclusion)
 * 4. Computes co-occurrence lift between variable card pairs
 * 5. Forms clusters from connected components in lift graph
 *
 * Output: ArchetypeClusterResult[] (one per qualifying archetype)
 */
import { Effect, Schema } from "effect";

import type { Pass, PassContext } from "../types.js";
import type { ArchetypeClusterResult, WeightedDecklistItem } from "./types.js";

import { PassExecutionError } from "../errors.js";
import { formClusters } from "./cluster.js";
import { computeLiftPairs, identifyCoreCards, identifyVariableCards } from "./lift.js";
import { DEFAULTS } from "./params.js";

// ---------------------------------------------------------------------------
// Output schema
// ---------------------------------------------------------------------------

const ClusterCardSchema = Schema.Struct({
  avgCopies: Schema.Number,
  category: Schema.Literal("energy", "pokemon", "trainer"),
  name: Schema.String,
  weightedInclusion: Schema.Number,
});

const CardClusterSchema = Schema.Struct({
  avgInclusion: Schema.Number,
  cards: Schema.Array(ClusterCardSchema),
  id: Schema.String,
});

const CoreCardSchema = Schema.Struct({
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

const ArchetypeClusterResultSchema = Schema.Struct({
  archetype: Schema.String,
  clusters: Schema.Array(CardClusterSchema),
  coreCards: Schema.Array(CoreCardSchema),
  signatureCards: Schema.Array(Schema.String),
  totalWeightedLists: Schema.Number,
  variableCards: Schema.Array(VariableCardSchema),
});

// ---------------------------------------------------------------------------
// Signature detection — attacker-based identity
// ---------------------------------------------------------------------------

/** Words that are prefixes/modifiers, not standalone pokemon names */
const PREFIX_WORDS = new Set([
  "ancient", "basic", "cornerstone", "cynthia's", "future", "hearthflame", "lillie's",
  "marnie's", "mask", "mega", "n's", "raging",
  "rocket's", "teal", "team", "wellspring",
]);

/**
 * Derive signature cards from archetype name + core card list.
 *
 * Signature = core Pokemon whose card name contains an archetype name token.
 * This identifies the primary/secondary attackers that define the archetype.
 * Support Pokemon (Munkidori, Fezandipiti, Budew, etc.) won't match because
 * their names don't appear in the archetype label.
 *
 * Uses longest-match-first: a card matched by a bigram token won't also
 * need to match a unigram, reducing false positives from prefix words.
 */
function deriveSignatureCards(
  archetype: string,
  coreCards: readonly { category: string; name: string }[],
): string[] {
  const tokens = tokenizeArchetypeName(archetype);
  const corePokemon = coreCards.filter((c) => c.category === "pokemon");

  const signatures: string[] = [];
  for (const pokemon of corePokemon) {
    const nameLower = pokemon.name.toLowerCase();
    const isMatch = tokens.some((token) => nameLower.includes(token.toLowerCase()));
    if (isMatch) {
      signatures.push(pokemon.name);
    }
  }

  return signatures;
}

/**
 * Tokenize an archetype name into potential pokemon name fragments.
 * Handles multi-word names like "Raging Bolt", "N's Zoroark", "Mega Absol".
 * Strips the "Box" suffix which indicates a toolbox archetype, not a pokemon.
 *
 * Strategy: produce bigrams first (higher specificity), then single words
 * that aren't common prefixes. Longer tokens are prioritized in matching.
 */
function tokenizeArchetypeName(archetype: string): string[] {
  const cleaned = archetype.replace(/\bBox\b/gi, "").trim();
  const words = cleaned.split(/\s+/).filter((w) => w.length > 0);
  const tokens: string[] = [];

  // Bigrams first — higher specificity (e.g., "Raging Bolt", "N's Zoroark", "Mega Absol")
  for (let i = 0; i < words.length - 1; i++) {
    tokens.push(`${words[i]} ${words[i + 1]}`);
  }

  // Single words — only if not a common prefix/modifier
  for (const word of words) {
    if (!PREFIX_WORDS.has(word.toLowerCase())) {
      tokens.push(word);
    }
  }

  return tokens;
}

// ---------------------------------------------------------------------------
// Pass definition
// ---------------------------------------------------------------------------

export const clusterPass: Pass<WeightedDecklistItem, ArchetypeClusterResult> = {
  execute: (input: readonly WeightedDecklistItem[], ctx: PassContext) =>
    Effect.gen(function* () {
      const coreThreshold = typeof ctx.params.coreThreshold === "number" ? ctx.params.coreThreshold : DEFAULTS.coreThreshold;
      const liftThreshold = typeof ctx.params.liftThreshold === "number" ? ctx.params.liftThreshold : DEFAULTS.liftThreshold;
      const minInclusion = typeof ctx.params.minInclusion === "number" ? ctx.params.minInclusion : DEFAULTS.minInclusion;
      const maxInclusion = typeof ctx.params.maxInclusion === "number" ? ctx.params.maxInclusion : DEFAULTS.maxInclusion;

      // Group by archetype
      const byArchetype = new Map<string, WeightedDecklistItem[]>();
      for (const item of input) {
        const existing = byArchetype.get(item.archetype) ?? [];
        existing.push(item);
        byArchetype.set(item.archetype, existing);
      }

      yield* Effect.logInfo(`Cluster pass: processing ${byArchetype.size} archetypes`);

      const results: ArchetypeClusterResult[] = [];

      for (const [archetype, items] of byArchetype) {
        const totalWeightedLists = items.reduce((sum, i) => sum + i.weight, 0);

        // 1. Core cards
        const coreCards = identifyCoreCards(items, coreThreshold);

        // 2. Signature cards — high-evo Pokemon whose name matches the archetype label.
        //    Archetype names are attacker-based (e.g. "Dragapult Dusknoir" = primary + secondary).
        //    We tokenize the archetype name then find core Pokemon whose card name
        //    contains any token as a substring (case-insensitive).
        const signatureCards = deriveSignatureCards(archetype, coreCards);

        // 3. Variable cards (wider window to capture more tech choices)
        const variableCardNames = identifyVariableCards(items, coreThreshold, minInclusion, maxInclusion);

        // Build variable card details with inclusion + avg copies
        const totalWeight = items.reduce((sum, i) => sum + i.weight, 0);
        const variableCards = variableCardNames.map((name) => {
          let weightedPresence = 0;
          let totalCopies = 0;
          let deckCount = 0;
          for (const item of items) {
            const card = item.cards.find((c) => c.name === name);
            if (card) {
              weightedPresence += item.weight;
              totalCopies += card.count;
              deckCount += 1;
            }
          }
          return {
            avgCopies: deckCount > 0 ? totalCopies / deckCount : 0,
            inclusion: totalWeight > 0 ? weightedPresence / totalWeight : 0,
            name,
          };
        }).sort((a, b) => b.inclusion - a.inclusion);

        // 4. Co-occurrence lift
        const liftPairs = computeLiftPairs(items, variableCardNames, liftThreshold);

        // 5. Form clusters
        const clusters = formClusters(liftPairs, items, archetype);

        yield* Effect.logDebug(
          `${archetype}: ${coreCards.length} core, ${signatureCards.length} signature, ${variableCards.length} variable, ${clusters.length} clusters`,
        );

        results.push({
          archetype,
          clusters: [...clusters],
          coreCards: [...coreCards],
          signatureCards,
          totalWeightedLists,
          variableCards,
        });
      }

      yield* Effect.logInfo(`Cluster pass complete: ${results.length} archetype profiles`);

      return results;
    }).pipe(
      Effect.mapError((cause) =>
        new PassExecutionError({
          cause,
          message: `Cluster pass failed: ${String(cause)}`,
          pass: "cluster",
        }),
      ),
    ),
  name: "cluster",
  outputSchema: ArchetypeClusterResultSchema,
};
