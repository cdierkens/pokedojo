/**
 * Pass 3: Write — generates editorial blurbs for the newsletter.
 *
 * Uses Gemini Pro for higher-quality creative writing. Takes ranked stories
 * with their source items and produces the final NewsletterEdition with
 * punchy headlines, 2-3 sentence blurbs, and source links.
 */
import { Effect, Schema } from "effect";

import type { NewsletterItem } from "../adapters/newsletter-item.js";
import type { NewsletterEdition, RankedStory, StoryCluster } from "./types.js";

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
          "headline": "Short Punchy Headline",
          "blurb": "2-3 sentence editorial summary.",
          "imageUrl": "optional-best-image-url"
        }
      ]
    }
  ]
}

Do NOT include source links — they will be added automatically from the source data.

Group stories by section. Order sections by importance (tournament results first, community last).`;

function buildPrompt(
  ranked: RankedStory[],
  clusters: StoryCluster[],
  items: NewsletterItem[],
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
        summary: item.summary,
        title: item.title,
        url: item.url,
      }));

    return {
      category: cluster.category,
      rank: r.rank,
      sectionEmoji: SECTION_META[cluster.category]?.emoji ?? "📰",
      sectionHeading: SECTION_META[cluster.category]?.heading ?? "News",
      storyItems,
      topic: cluster.topic,
    };
  }).filter(Boolean);

  return `Today's date: ${today}

Write the Dojo Dispatch newsletter for these ${stories.length} stories:

${JSON.stringify(stories, null, 2)}

Remember: group by section, pick the best image from each story's items (prefer PokéBeach/Pokemon.com images over YouTube thumbnails). Do NOT generate source links — they are added automatically.`;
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
// Main
// ---------------------------------------------------------------------------

export const writeEdition = (
  ranked: RankedStory[],
  clusters: StoryCluster[],
  items: NewsletterItem[],
): Effect.Effect<
  NewsletterEdition,
  GeminiApiError | GeminiAuthError | GeminiParseError,
  GeminiService
> =>
  Effect.gen(function* () {
    const gemini = yield* GeminiService;
    const prompt = buildPrompt(ranked, clusters, items);

    const raw = yield* gemini.generateJson({
      model: "gemini-2.5-pro",
      prompt,
      systemPrompt: SYSTEM_PROMPT,
    });

    // Decode without sources — Gemini only produces headline/blurb/imageUrl
    const geminiResponse = yield* Effect.mapError(
      Schema.decodeUnknown(GeminiWriteResponseSchema)(raw),
      (e) => new GeminiParseError({ message: `Invalid write response: ${String(e)}` }),
    );

    // Build a lookup: clusterId → cluster
    const clusterMap = new Map(clusters.map((c) => [c.id, c]));

    // Build a lookup: category → ordered list of clusters (matching ranked order)
    const categoryToClusters = new Map<string, StoryCluster[]>();
    for (const r of ranked) {
      const cluster = clusterMap.get(r.clusterId);
      if (!cluster) continue;
      const existing = categoryToClusters.get(cluster.category) ?? [];
      existing.push(cluster);
      categoryToClusters.set(cluster.category, existing);
    }

    // Attach real sources to each story
    const sections = geminiResponse.sections.map((section) => {
      const clustersForCategory = categoryToClusters.get(section.category) ?? [];

      const stories = section.stories.map((story, storyIdx) => {
        const cluster = clustersForCategory[storyIdx];
        const sources = cluster
          ? buildSourcesFromCluster(cluster, items)
          : [];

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

/** Build deduplicated source links from a cluster's real items */
function buildSourcesFromCluster(
  cluster: StoryCluster,
  items: NewsletterItem[],
): { label: string; title: string; url: string }[] {
  const seen = new Set<string>();
  const sources: { label: string; title: string; url: string }[] = [];

  for (const idx of cluster.itemIndices) {
    const item = items[idx];
    if (!item?.url) continue;

    const normalizedUrl = item.url.toLowerCase();
    if (seen.has(normalizedUrl)) continue;
    seen.add(normalizedUrl);

    const label = item.sourceLabel ?? SOURCE_LABELS[item.source] ?? item.source;
    sources.push({ label, title: item.title, url: item.url });
  }

  return sources;
}
