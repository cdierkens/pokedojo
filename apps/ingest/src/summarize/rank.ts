/**
 * Pass 2: Rank — scores story clusters and selects the top 5-7 for the newsletter.
 *
 * Uses Gemini Flash with engagement signals (Reddit score, source diversity,
 * recency) to pick the most newsworthy stories. Ensures category variety.
 */
import { Effect, Schema } from "effect";

import type { RankedStory, StoryCluster } from "./types.js";

import { GeminiApiError, GeminiAuthError, GeminiParseError, GeminiService } from "./gemini.js";
import { RankResponseSchema } from "./types.js";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const MIN_STORIES = 5;
const MAX_STORIES = 7;

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are a newsletter editor for Dojo Dispatch, a weekly competitive Pokémon TCG newsletter.

Your job: pick the ${MIN_STORIES}-${MAX_STORIES} most important/interesting stories from the provided clusters.

Prioritization guidelines (in order):
1. Major tournament results (Regionals, Internationals, Worlds)
2. Significant meta shifts or new top-performing decks
3. Official announcements (bans, rule changes, new sets)
4. Strategy content with high engagement
5. Community discussion with broad appeal

Additional rules:
- Ensure section variety — don't pick 5 tournament results if there's interesting strategy/meta content
- Multi-source stories (covered by multiple sites) are more newsworthy
- Higher Reddit scores and YouTube views indicate community interest
- More recent content is preferred over older content
- Pick exactly ${MIN_STORIES} to ${MAX_STORIES} stories

EXCLUSION (safety net):
NEVER select stories primarily about these off-topic games, even if they appear in the input:
- Pokémon TCG Pocket (mobile game)
- Digimon, Yu-Gi-Oh!, Magic: The Gathering, One Piece, Lorcana, Flesh and Blood, Vanguard, Hearthstone
Stories about Pokémon TCG Live / PTCGO ARE allowed (same physical card game, digital client).

Respond with valid JSON:
{
  "selected": [
    { "clusterId": "the-cluster-id", "rank": 1, "reason": "Brief reason for inclusion" }
  ]
}

Rank 1 = top story (most important). Order matters.`;

function buildPrompt(clusters: StoryCluster[]): string {
  const compact = clusters.map((c) => ({
    category: c.category,
    id: c.id,
    itemCount: c.itemIndices.length,
    signals: c.signals,
    topic: c.topic,
  }));

  return `Select the top ${MIN_STORIES}-${MAX_STORIES} stories from these ${clusters.length} clusters:\n\n${JSON.stringify(compact, null, 2)}`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export const rankClusters = (
  clusters: StoryCluster[],
): Effect.Effect<
  RankedStory[],
  GeminiApiError | GeminiAuthError | GeminiParseError,
  GeminiService
> =>
  Effect.gen(function* () {
    // If we have fewer clusters than the max, take them all (no need to rank)
    if (clusters.length <= MAX_STORIES) {
      return clusters.map((c, i) => ({
        clusterId: c.id,
        rank: i + 1,
        reason: "Included (total clusters within limit)",
      }));
    }

    const gemini = yield* GeminiService;
    const prompt = buildPrompt(clusters);

    const raw = yield* gemini.generateJson({
      model: "gemini-2.5-flash",
      prompt,
      systemPrompt: SYSTEM_PROMPT,
    });

    const parsed = yield* Effect.mapError(
      Schema.decodeUnknown(RankResponseSchema)(raw),
      (e) => new GeminiParseError({ message: `Invalid rank response: ${String(e)}` }),
    );

    // Validate selected clusters exist
    const clusterIds = new Set(clusters.map((c) => c.id));
    const valid = parsed.selected.filter((s) => clusterIds.has(s.clusterId));

    // Ensure we have at least MIN_STORIES
    if (valid.length < MIN_STORIES) {
      // Fill with highest-signal clusters not already selected
      const selectedIds = new Set(valid.map((s) => s.clusterId));
      const remaining = clusters
        .filter((c) => !selectedIds.has(c.id))
        .sort((a, b) => b.signals.sourceCount - a.signals.sourceCount);

      for (const cluster of remaining) {
        if (valid.length >= MIN_STORIES) break;
        valid.push({
          clusterId: cluster.id,
          rank: valid.length + 1,
          reason: "Auto-filled to meet minimum story count",
        });
      }
    }

    // Cap at MAX_STORIES
    return valid.slice(0, MAX_STORIES);
  });
