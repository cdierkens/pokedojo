/**
 * Pass 1: Cluster — groups raw newsletter items into story topics.
 *
 * Uses Gemini Flash to semantically group items that cover the same
 * event or topic (e.g., Reddit thread + YouTube video + article about NAIC).
 * Then computes engagement signals per cluster for the ranking pass.
 */
import { Effect, Schema } from "effect";

import type { NewsletterItem } from "../adapters/newsletter-item.js";
import type { StoryCluster } from "./types.js";

import { GeminiApiError, GeminiAuthError, GeminiParseError, GeminiService } from "./gemini.js";
import { ClusterResponseSchema } from "./types.js";

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are a content clustering engine for a competitive Pokémon TCG newsletter.

Your job: group newsletter items into BROAD thematic clusters. Each cluster should represent a newsletter-worthy topic with multiple perspectives and sources.

Rules:
- Target 8-15 clusters total. Prefer FEWER, BROADER clusters over many narrow ones.
- CROSS-PLATFORM GROUPING IS CRITICAL: A YouTube video, a Reddit discussion, and an article about the SAME TOPIC belong in the SAME cluster. The "source" field tells you where it came from — ignore it when deciding clusters. Group by TOPIC, not by platform.
  - Example: A YouTube tier list video + a Reddit "what's the best deck?" thread + a PokéBeach meta article → ALL in one "Meta Analysis" cluster
  - Example: A YouTube tournament recap + a Reddit tournament discussion + a Limitless standings page → ALL in one tournament cluster
  - Example: A YouTube deck profile + a Reddit "how to play X?" thread → same strategy cluster
- Group liberally: items about the same tournament, format, meta archetype, or news theme belong together REGARDLESS of whether they are videos, Reddit posts, articles, or data.
- A cluster should ideally have 5-15 items from MULTIPLE platforms. Clusters with only YouTube or only Reddit suggest you're splitting by source instead of topic.
- Only create a single-item cluster if the item is truly unique with no thematic overlap.
- Each cluster gets a short descriptive topic name (e.g., "NAIC 2026 Results", "Charizard ex Deck Guide")
- Assign one category per cluster from: community, event-announcement, meta-analysis, news, rules-update, set-reveal, strategy, tournament-results
- Use the most specific category that fits (prefer tournament-results over news for tournament coverage)

CREATOR CONTEXT:
Items may include a "creator" field (YouTube channel name or Twitter handle). Use this for:
- POCKET DETECTION: If creator name contains "Pocket" (e.g., "spragels Pocket", "PocketTCG"), that creator makes TCG Pocket content. Mark their items as off-topic UNLESS the title clearly references the physical card game (mentions real set names like "Pitch Black", "Surging Sparks", real tournament names, or physical card mechanics).
- ATTRIBUTION: Group items from the same creator about the same topic together.

TOPIC REJECTION:
This newsletter covers the physical Pokémon Trading Card Game ONLY.
Mark a cluster with "rejected": true if it is primarily about any of these OFF-TOPIC games:
- Pokémon TCG Pocket (mobile game — different rules, different card pool). HINT: creators with "Pocket" in their name, gameplay of 3-card bench format, or references to Pocket-exclusive mechanics are strong signals.
- Digimon Card Game
- Yu-Gi-Oh!
- Magic: The Gathering / MTG
- One Piece Card Game
- Disney Lorcana
- Flesh and Blood
- Cardfight!! Vanguard
- Hearthstone
Do NOT reject clusters about Pokémon TCG Live or PTCGO (these are digital versions of the same physical game).
If a cluster mixes on-topic and off-topic items, keep it (do not reject) but exclude off-topic item indices.

TWITTER CONTENT FILTERING:
Twitter items must be about COMPETITIVE Pokémon TCG to be included. Reject Twitter content that is:
- Fan art, memes, food/baking themed around Pokémon
- Personal life updates from Pokémon personalities
- Scalper/reseller drama or confrontation videos
- Collection showcases with no competitive relevance
- Pokémon franchise content not specific to the TCG (anime, games, merchandise)
Only keep Twitter items that discuss: tournament results, meta analysis, deck builds, rule changes, set reveals, competitive strategy, or community discussion about competitive play.

Respond with valid JSON matching this shape:
{
  "clusters": [
    { "id": "slug-id", "topic": "Human Topic Name", "category": "category-key", "itemIndices": [0, 3, 7, 12, 15, 20] },
    { "id": "off-topic-slug", "topic": "Off-Topic Name", "category": "news", "itemIndices": [2], "rejected": true }
  ]
}

itemIndices reference the position in the input array (0-indexed).
Every input item must appear in exactly one cluster.`;

function buildPrompt(items: NewsletterItem[]): string {
  const compact = items.map((item, i) => ({
    category: item.category,
    ...(item.creatorName ? { creator: item.creatorName } : {}),
    idx: i,
    source: item.source,
    summary: item.summary.slice(0, 150),
    title: item.title,
  }));

  return `Group these ${items.length} newsletter items into story clusters:\n\n${JSON.stringify(compact, null, 2)}`;
}

// ---------------------------------------------------------------------------
// Signal computation
// ---------------------------------------------------------------------------

function computeSignals(items: NewsletterItem[]): StoryCluster["signals"] {
  const sources = new Set(items.map((i) => i.source));
  const now = Date.now();
  const timestamps = items
    .map((i) => new Date(i.publishedAt).getTime())
    .filter((timestamp) => Number.isFinite(timestamp));
  const recencyHours = timestamps.length > 0
    ? Math.round((now - Math.max(...timestamps)) / (1000 * 60 * 60))
    : undefined;

  // Extract Reddit scores from summary (we embed "Score: N" in Reddit adapter summaries)
  const redditScores = items
    .filter((i) => i.source === "reddit")
    .map((i) => {
      const match = /Score:\s*(\d+)/i.exec(i.summary);
      return match ? parseInt(match[1], 10) : undefined;
    })
    .filter((s): s is number => s !== undefined);

  return {
    ...(redditScores.length > 0 && { maxRedditScore: Math.max(...redditScores) }),
    ...(recencyHours !== undefined && { recencyHours }),
    sourceCount: sources.size,
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export const clusterItems = (
  items: NewsletterItem[],
): Effect.Effect<
  StoryCluster[],
  GeminiApiError | GeminiAuthError | GeminiParseError,
  GeminiService
> =>
  Effect.gen(function* () {
    if (items.length === 0) return [];

    // For very small batches, skip LLM — each item is its own cluster
    if (items.length <= 3) {
      return items.map((item, i) => ({
        category: item.category,
        id: `single-${i}`,
        itemIndices: [i],
        signals: computeSignals([item]),
        topic: item.title,
      }));
    }

    const gemini = yield* GeminiService;
    const prompt = buildPrompt(items);

    const raw = yield* gemini.generateJson({
      maxOutputTokens: 32768,
      model: "gemini-2.5-flash",
      prompt,
      systemPrompt: SYSTEM_PROMPT,
    });

    const parsed = yield* Effect.mapError(
      Schema.decodeUnknown(ClusterResponseSchema)(raw),
      (e) => new GeminiParseError({ message: `Invalid cluster response: ${String(e)}` }),
    );

    // Validate all indices are accounted for — collect orphans
    const allIndices = new Set(parsed.clusters.flatMap((c) => c.itemIndices));
    const orphans: { category: string; id: string; itemIndices: number[]; topic: string }[] = [];
    for (let i = 0; i < items.length; i++) {
      if (!allIndices.has(i)) {
        orphans.push({
          category: items[i].category,
          id: `orphan-${i}`,
          itemIndices: [i],
          topic: items[i].title,
        });
      }
    }

    const allClusters = [...parsed.clusters, ...orphans].filter(
      (c) => !("rejected" in c && c.rejected),
    );

    // Enrich with computed signals
    const categoryFallback = (raw: string): StoryCluster["category"] => {
      switch (raw) {
        case "community":
        case "event-announcement":
        case "meta-analysis":
        case "news":
        case "rules-update":
        case "set-reveal":
        case "strategy":
        case "tournament-results":
          return raw;
        default:
          return "community";
      }
    };

    const clusters: StoryCluster[] = allClusters.map((c) => {
      const clusterItems = c.itemIndices.map((idx) => items[idx]).filter(Boolean);
      return {
        category: categoryFallback(c.category),
        id: c.id,
        itemIndices: [...c.itemIndices],
        signals: computeSignals(clusterItems),
        topic: c.topic,
      };
    });

    return clusters;
  });
