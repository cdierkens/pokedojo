/**
 * Pass 3: Write — generates editorial blurbs for the newsletter.
 *
 * Uses Gemini Pro for higher-quality creative writing. Takes ranked stories
 * with their source items and produces the final NewsletterEdition with
 * punchy headlines, 2-3 sentence blurbs, and source links.
 */
import { Effect, Schema } from "effect";

import type { NewsletterItem } from "../adapters/newsletter-item.js";
import type { CreatorAppearance } from "../editions/creator-history.js";
import type { GeminiRankedSource, NewsletterEdition, RankedStory, StoryCluster } from "./types.js";

import { GeminiApiError, GeminiAuthError, GeminiParseError, GeminiService } from "./gemini.js";
import { GeminiWriteResponseSchema, SECTION_META } from "./types.js";

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You write for Dojo Dispatch, a weekly newsletter for competitive Pokémon TCG players.

Your tone: a knowledgeable friend who curates the best content from around the web. You're conversational, you use TCG jargon naturally (meta, tech, matchup spread, prize trade), and you give readers quick context on why each story matters. You don't do original analysis — you surface and contextualize what's happening in the community.

Style rules:
- Headlines: 5-10 words, punchy, no clickbait
- Blurbs: 2-3 sentences. First sentence hooks with what happened. Remaining sentences explain why it matters or what readers should check out.
- Never say "In this video..." or "This article..." — write like you're texting a friend about what happened
- Use present tense for current events ("Charizard ex dominates..." not "dominated")
- Include specific details when available (player names, deck archetypes, tournament names)

Source ranking rules:
- For each story, pick the top 3 most relevant sources from the provided items
- Rank by editorial value: which links would YOU click to learn more?
- Prefer diverse creators — don't put the same creator as the #1 source in more than 2 stories
- Return them in the "topSources" field as [{url, reason}]

Output format — respond with valid JSON:
{
  "id": "YYYY-MM-DD",
  "generatedAt": "ISO-8601-timestamp",
  "intro": "1-2 sentence newsletter opener that sets the scene for the week",
  "sections": [
    {
      "category": "category-key",
      "emoji": "emoji",
      "stories": [
        {
          "clusterId": "the-cluster-id-from-input",
          "headline": "Short Punchy Headline",
          "blurb": "2-3 sentence editorial summary.",
          "imageUrl": "optional-best-image-url",
          "topSources": [
            {"url": "exact-url-from-items", "reason": "why this source is most relevant"}
          ]
        }
      ]
    }
  ]
}

The topSources URLs MUST be exact matches from the source items provided. Pick up to 3 per story.
Each story MUST include the clusterId from the input data so sources can be matched correctly.

Group stories by section. Order sections by importance (tournament results first, community last).`;

function buildPrompt(
  ranked: RankedStory[],
  clusters: StoryCluster[],
  items: NewsletterItem[],
  creatorHistory?: readonly CreatorAppearance[],
): string {
  const today = new Date().toISOString().slice(0, 10);
  const clusterMap = new Map(clusters.map((c) => [c.id, c]));

  const stories = ranked.map((r) => {
    const cluster = clusterMap.get(r.clusterId);
    if (!cluster) return null;

    const storyItems = cluster.itemIndices
      .map((idx) => items[idx])
      .filter(Boolean)
      .map((item) => ({
        imageUrl: item.imageUrl,
        source: item.source,
        sourceLabel: item.sourceLabel ?? SOURCE_LABELS[item.source] ?? item.source,
        summary: item.summary,
        title: item.title,
        url: item.url,
      }));

    return {
      category: cluster.category,
      clusterId: r.clusterId,
      rank: r.rank,
      sectionEmoji: SECTION_META[cluster.category]?.emoji ?? "📰",
      sectionHeading: SECTION_META[cluster.category]?.heading ?? "News",
      storyItems,
      topic: cluster.topic,
    };
  }).filter(Boolean);

  let historyBlock = "";
  if (creatorHistory && creatorHistory.length > 0) {
    const lines = creatorHistory.map(
      (a) => `  - ${a.creatorId}: featured ${String(a.storyCount)} time(s) in edition ${a.editionId}`,
    );
    historyBlock = `\n\nCreator history (recent editions — try to avoid over-featuring the same creators):\n${lines.join("\n")}`;
  }

  return `Today's date: ${today}

Write the Dojo Dispatch newsletter for these ${stories.length} stories:

${JSON.stringify(stories, null, 2)}

For each story, select the top 3 most relevant source URLs from the storyItems and include them in "topSources". The URLs must exactly match the item URLs provided. Always include the "clusterId" field from each story's input data in your output.${historyBlock}

Remember: group by section, pick the best image from each story's items (prefer PokéBeach/Pokemon.com images over YouTube thumbnails).`;
}

// ---------------------------------------------------------------------------
// Source label mapping
// ---------------------------------------------------------------------------

const SOURCE_LABELS: Record<string, string> = {
  "limitless": "Limitless TCG",
  "pokebeach": "PokéBeach",
  "pokemon.com": "Pokémon.com",
  "reddit": "r/pkmntcg",
  "youtube": "YouTube",
};

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

// ---------------------------------------------------------------------------
// Source selection — picks top 3 from LLM ranking or falls back
// ---------------------------------------------------------------------------

const MAX_SOURCES = 3;

export interface WriteEditionOptions {
  readonly creatorHistory?: readonly CreatorAppearance[];
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

/**
 * Select the top sources for a story:
 * 1. Match LLM-ranked URLs against real cluster items (capped at 3)
 * 2. If fewer than 3 match, fall back to first diverse sources from cluster
 */
export function selectTopSources(
  llmRanked: readonly GeminiRankedSource[] | undefined,
  clusterItems: readonly NewsletterItem[],
): { label: string; title: string; url: string }[] {
  const matched: { label: string; title: string; url: string }[] = [];

  if (llmRanked && llmRanked.length > 0) {
    const itemsByUrl = new Map(
      clusterItems.map((item) => [item.url.toLowerCase(), item]),
    );

    for (const ranked of llmRanked) {
      if (matched.length >= MAX_SOURCES) break;
      const item = itemsByUrl.get(ranked.url.toLowerCase());
      if (item) {
        matched.push({
          label: item.sourceLabel ?? SOURCE_LABELS[item.source] ?? item.source,
          title: item.title,
          url: item.url,
        });
      }
    }
  }

  // If we got enough, return them
  if (matched.length >= MAX_SOURCES) {
    return matched;
  }

  // Fallback: fill with diverse sources from the cluster (skip already-matched)
  if (matched.length === 0) {
    // Full fallback — prefer diverse sources (different platforms)
    const seen = new Set<string>();
    const seenSources = new Set<string>();
    const fallback: { label: string; title: string; url: string }[] = [];

    // First pass: pick one per unique source platform
    for (const item of clusterItems) {
      if (fallback.length >= MAX_SOURCES) break;
      const normalizedUrl = item.url.toLowerCase();
      if (seen.has(normalizedUrl)) continue;
      if (seenSources.has(item.source)) continue;
      seen.add(normalizedUrl);
      seenSources.add(item.source);

      fallback.push({
        label: item.sourceLabel ?? SOURCE_LABELS[item.source] ?? item.source,
        title: item.title,
        url: item.url,
      });
    }

    // Second pass: fill remaining slots if needed
    for (const item of clusterItems) {
      if (fallback.length >= MAX_SOURCES) break;
      const normalizedUrl = item.url.toLowerCase();
      if (seen.has(normalizedUrl)) continue;
      seen.add(normalizedUrl);

      fallback.push({
        label: item.sourceLabel ?? SOURCE_LABELS[item.source] ?? item.source,
        title: item.title,
        url: item.url,
      });
    }

    return fallback;
  }

  // Partial match — fill remaining from unmatched items, preferring source diversity
  const matchedUrls = new Set(matched.map((m) => m.url.toLowerCase()));
  const matchedSources = new Set(matched.map((m) => m.label));

  // First: prefer items from different sources
  for (const item of clusterItems) {
    if (matched.length >= MAX_SOURCES) break;
    if (matchedUrls.has(item.url.toLowerCase())) continue;
    const label = item.sourceLabel ?? SOURCE_LABELS[item.source] ?? item.source;
    if (matchedSources.has(label)) continue;
    matchedUrls.add(item.url.toLowerCase());
    matchedSources.add(label);
    matched.push({ label, title: item.title, url: item.url });
  }

  // Then: fill any remaining slots regardless of source
  for (const item of clusterItems) {
    if (matched.length >= MAX_SOURCES) break;
    if (matchedUrls.has(item.url.toLowerCase())) continue;
    const label = item.sourceLabel ?? SOURCE_LABELS[item.source] ?? item.source;
    matched.push({ label, title: item.title, url: item.url });
  }

  return matched;
}

export const writeEdition = (
  ranked: RankedStory[],
  clusters: StoryCluster[],
  items: NewsletterItem[],
  options?: WriteEditionOptions,
): Effect.Effect<
  NewsletterEdition,
  GeminiApiError | GeminiAuthError | GeminiParseError,
  GeminiService
> =>
  Effect.gen(function* () {
    const gemini = yield* GeminiService;
    const prompt = buildPrompt(ranked, clusters, items, options?.creatorHistory);

    const raw = yield* gemini.generateJson({
      model: "gemini-2.5-pro",
      prompt,
      systemPrompt: SYSTEM_PROMPT,
    });

    // Decode — now includes optional topSources per story
    const geminiResponse = yield* Effect.mapError(
      Schema.decodeUnknown(GeminiWriteResponseSchema)(raw),
      (e) => new GeminiParseError({ message: `Invalid write response: ${String(e)}` }),
    );

    // Build a lookup: clusterId → cluster
    const clusterMap = new Map(clusters.map((c) => [c.id, c]));

    // Attach real sources to each story using clusterId for direct mapping
    const sections = geminiResponse.sections.map((section) => {
      const stories = section.stories.map((story) => {
        // Direct lookup by clusterId (preferred) — falls back to empty
        const cluster = story.clusterId
          ? clusterMap.get(story.clusterId)
          : undefined;
        const clusterRealItems = cluster
          ? cluster.itemIndices.map((idx) => items[idx]).filter(Boolean)
          : [];

        const sources = selectTopSources(story.topSources, clusterRealItems);

        return {
          blurb: story.blurb,
          headline: story.headline,
          imageUrl: story.imageUrl,
          sources,
        };
      });

      return {
        category: section.category,
        emoji: section.emoji,
        stories,
      };
    });

    return {
      generatedAt: geminiResponse.generatedAt,
      id: geminiResponse.id,
      intro: geminiResponse.intro,
      sections,
    };
  });

