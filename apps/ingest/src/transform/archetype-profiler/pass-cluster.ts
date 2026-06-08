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

      // Collect all archetype core Pokemon for signature detection
      const archetypeCorePokemon = new Map<string, Set<string>>();
      for (const [archetype, items] of byArchetype) {
        const core = identifyCoreCards(items, coreThreshold);
        const pokemonNames = new Set(
          core.filter((c) => c.category === "pokemon").map((c) => c.name),
        );
        archetypeCorePokemon.set(archetype, pokemonNames);
      }

      for (const [archetype, items] of byArchetype) {
        const totalWeightedLists = items.reduce((sum, i) => sum + i.weight, 0);

        // 1. Core cards
        const coreCards = identifyCoreCards(items, coreThreshold);

        // 2. Signature cards — core Pokemon unique to this archetype (not in 5+ others)
        const corePokemon = archetypeCorePokemon.get(archetype) ?? new Set();
        const signatureCards: string[] = [];
        for (const pokemon of corePokemon) {
          let otherArchetypeCount = 0;
          for (const [other, otherPokemon] of archetypeCorePokemon) {
            if (other !== archetype && otherPokemon.has(pokemon)) {
              otherArchetypeCount += 1;
            }
          }
          if (otherArchetypeCount < 5) {
            signatureCards.push(pokemon);
          }
        }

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
