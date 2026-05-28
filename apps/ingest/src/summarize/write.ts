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
import { SECTION_META, WriteResponseSchema } from "./types.js";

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
          "sources": [{ "label": "Source Name", "title": "Original Title", "url": "https://..." }],
          "imageUrl": "optional-best-image-url"
        }
      ]
    }
  ]
}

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

Remember: group by section, include source links, pick the best image from each story's items (prefer PokéBeach/Pokemon.com images over YouTube thumbnails).`;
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

    const edition = yield* Effect.mapError(
      Schema.decodeUnknown(WriteResponseSchema)(raw),
      (e) => new GeminiParseError({ message: `Invalid write response: ${String(e)}` }),
    );

    return edition;
  });
