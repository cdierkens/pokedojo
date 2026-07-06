/**
 * Pass 3: LLM Label
 *
 * Takes ArchetypeClusterResult[], asks Gemini for strategic role labels
 * per cluster based on card names and archetype context, outputs ArchetypeProfile[].
 *
 * NOTE: Future enhancement — fetch card texts from TCGdex/Firestore to provide
 * richer context to the LLM. Currently relies on card names + archetype context
 * which produces acceptable labels for well-known cards.
 */
import { Effect, Schema } from "effect";

import type { Pass, PassContext } from "../types.js";
import type { ArchetypeClusterResult, ArchetypeProfile, LabeledCluster } from "./types.js";

import { PassExecutionError } from "../errors.js";

// ---------------------------------------------------------------------------
// Output schema
// ---------------------------------------------------------------------------

const ClusterCardSchema = Schema.Struct({
  avgCopies: Schema.Number,
  category: Schema.Literal("energy", "pokemon", "trainer"),
  name: Schema.String,
  weightedInclusion: Schema.Number,
});

const LabeledClusterSchema = Schema.Struct({
  avgInclusion: Schema.Number,
  cards: Schema.Array(ClusterCardSchema),
  id: Schema.String,
  role: Schema.NullOr(Schema.String),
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

const ArchetypeProfileSchema = Schema.Struct({
  archetype: Schema.String,
  clusters: Schema.Array(LabeledClusterSchema),
  coreCards: Schema.Array(CoreCardSchema),
  formatWindow: Schema.String,
  lastUpdated: Schema.String,
  signatureCards: Schema.Array(Schema.String),
  totalWeightedLists: Schema.Number,
  variableCards: Schema.Array(VariableCardSchema),
});

// ---------------------------------------------------------------------------
// Prompt building
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are a competitive Pokemon TCG analyst. Given a cluster of cards from a specific archetype, explain the strategic role this group serves in one concise sentence.

Focus on BEHAVIORAL purpose — what the cards DO together in the deck's game plan — not just the mechanical category.

Good examples:
- "Spreads bench damage across multiple turns to set up simultaneous knockouts"
- "Bypasses evolution stages to establish Stage 2 attackers in a single turn"
- "Disrupts opponent's hand after taking a prize to prevent counterplay"

Bad examples (too generic):
- "Draw support cards"
- "Energy acceleration"
- "Evolution line"

If you cannot determine a clear strategic purpose, respond with just: UNCERTAIN`;

function buildClusterPrompt(archetype: string, coreCardNames: readonly string[], clusterCards: readonly { name: string }[]): string {
  return `Archetype: ${archetype}
Core cards: ${coreCardNames.join(", ")}

Cluster cards: ${clusterCards.map((c) => c.name).join(", ")}

What strategic role does this cluster of cards serve in the ${archetype} deck's game plan? One sentence.`;
}

// ---------------------------------------------------------------------------
// Pass definition
// ---------------------------------------------------------------------------

export const llmLabelPass: Pass<ArchetypeClusterResult, ArchetypeProfile> = {
  execute: (input: readonly ArchetypeClusterResult[], ctx: PassContext) =>
    Effect.gen(function* () {
      const formatStart = typeof ctx.params.formatStart === "string" ? ctx.params.formatStart : "2025-09-01";
      const now = new Date().toISOString();
      const formatWindow = `${formatStart}/${now.slice(0, 10)}`;

      const profiles: ArchetypeProfile[] = [];

      for (const result of input) {
        const labeledClusters: LabeledCluster[] = [];

        for (const cluster of result.clusters) {
          let role: null | string = null;

          const prompt = buildClusterPrompt(
            result.archetype,
            result.coreCards.map((c) => c.name),
            cluster.cards,
          );

          const response = yield* ctx.llm.generateContent({
            maxOutputTokens: 256,
            model: "gemini-2.5-flash",
            prompt,
            systemPrompt: SYSTEM_PROMPT,
          }).pipe(
            Effect.map((text) => text.trim()),
            Effect.matchEffect({
              onFailure: (error) =>
                Effect.zipRight(
                  Effect.logWarning(
                    `[archetype-profiler] cluster label LLM failed (${error._tag}); degrading to "UNCERTAIN"`,
                  ),
                  Effect.succeed("UNCERTAIN"),
                ),
              onSuccess: (text) => Effect.succeed(text),
            }),
          );

          if (response !== "UNCERTAIN" && response.length > 10 && response.length < 200) {
            role = response;
          }

          labeledClusters.push({
            avgInclusion: cluster.avgInclusion,
            cards: [...cluster.cards],
            id: cluster.id,
            role,
          });
        }

        profiles.push({
          archetype: result.archetype,
          clusters: labeledClusters,
          coreCards: [...result.coreCards],
          formatWindow,
          lastUpdated: now,
          signatureCards: [...result.signatureCards],
          totalWeightedLists: result.totalWeightedLists,
          variableCards: [...result.variableCards],
        });

        yield* Effect.logDebug(
          `Labeled ${labeledClusters.length} clusters for ${result.archetype}`,
        );
      }

      yield* Effect.logInfo(`LLM label pass complete: ${profiles.length} profiles labeled`);

      return profiles;
    }).pipe(
      Effect.mapError((cause) =>
        new PassExecutionError({
          cause,
          message: `LLM label pass failed: ${String(cause)}`,
          pass: "llm-label",
        }),
      ),
    ),
  name: "llm-label",
  outputSchema: ArchetypeProfileSchema,
};
