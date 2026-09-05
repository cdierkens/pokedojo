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

Highlight rules — YOUR job in this pass:
- For each story, you MAY name up to 3 URLs as "highlights" — the links a reader should click if they only click one.
- Prefer 1-2 highlights when the story has a clear anchor (one video or article that IS the story — e.g., a single tournament recap, a single card reveal).
- Use 0 highlights for aggregate stories where many sources contribute roughly equally (e.g., a broad meta shift synthesized from multiple takes).
- Never more than 3 highlights per story. Never invent URLs — copy exactly from the input storyItems.
- Include a short "reason" per highlight explaining why it's the anchor (not shown to readers; used for debugging).
- Do NOT fill in the remaining supporting sources — a follow-up pass handles that with global platform-diversity constraints.

Output format — respond with valid JSON:
{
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
          "highlights": [
            { "url": "https://exact-url-from-input", "reason": "why this is the anchor" }
          ]
        }
      ]
    }
  ]
}

Each story MUST include the clusterId from the input data so sources can be matched correctly. The "highlights" array is optional — omit it or use [] for aggregate stories.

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

Always include the "clusterId" field from each story's input data in your output. For each story, decide whether it has a clear anchor (1-2 highlights) or is an aggregate (0 highlights). Never more than 3.${historyBlock}

Remember: group by section, pick the best image from each story's items (prefer PokéBeach/Pokemon.com images over YouTube thumbnails).`;
}

// ---------------------------------------------------------------------------
// Source label mapping
// ---------------------------------------------------------------------------

const SOURCE_LABELS: Record<string, string> = {
  "limitless": "Limitless TCG",
  "pokebeach": "PokéBeach",
  "pokemon.com": "Pokémon.com",
  "pokemoncard": "PokémonCard.io",
  "reddit": "r/pkmntcg",
  "tcgplayer": "TCGPlayer",
  "twitter": "Twitter",
  "youtube": "YouTube",
};

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

// ---------------------------------------------------------------------------
// Source selection — picks top 3 from LLM ranking or falls back
// ---------------------------------------------------------------------------

const MAX_SOURCES = 5;

export interface WriteEditionOptions {
  readonly creatorHistory?: readonly CreatorAppearance[];
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

/**
 * Pick up to MAX_SOURCES items, enforcing pinned-first ordering and platform diversity:
 * 0. Pinned URLs (editor highlights) go first, in the order given.
 * 1. Best item from each unique platform (one per platform) fills remaining slots.
 * 2. Fill remaining slots with next-best from any platform.
 *
 * Uses LLM picks as the priority ordering when available,
 * falls back to cluster item order.
 */
export function selectTopSources(
  llmRanked: readonly GeminiRankedSource[] | undefined,
  clusterItems: readonly NewsletterItem[],
  pinnedUrls: readonly string[] = [],
): { label: string; title: string; url: string }[] {
  // Only consider items with actual URLs
  const validItems = clusterItems.filter((item) => item.url.length > 0);
  const itemsByUrl = new Map(
    validItems.map((item) => [item.url.toLowerCase(), item]),
  );

  const result: { label: string; title: string; url: string }[] = [];
  const pickedPlatforms = new Set<string>();
  const pickedUrls = new Set<string>();

  const push = (item: NewsletterItem): void => {
    pickedPlatforms.add(item.source);
    pickedUrls.add(item.url.toLowerCase());
    result.push({
      label: item.sourceLabel ?? SOURCE_LABELS[item.source] ?? item.source,
      title: item.title,
      url: item.url,
    });
  };

  // Pass 0: Pinned highlights first, in given order
  for (const url of pinnedUrls) {
    if (result.length >= MAX_SOURCES) break;
    const item = itemsByUrl.get(url.toLowerCase());
    if (item && !pickedUrls.has(item.url.toLowerCase())) {
      push(item);
    }
  }

  // Build priority-ordered candidate list for supporting picks:
  // LLM picks first, then remaining cluster items
  const candidates: NewsletterItem[] = [];
  const seenInCandidates = new Set<string>();

  if (llmRanked && llmRanked.length > 0) {
    for (const ranked of llmRanked) {
      if (!ranked.url) continue;
      const item = itemsByUrl.get(ranked.url.toLowerCase());
      if (item && !seenInCandidates.has(item.url.toLowerCase()) && !pickedUrls.has(item.url.toLowerCase())) {
        candidates.push(item);
        seenInCandidates.add(item.url.toLowerCase());
      }
    }
  }

  for (const item of validItems) {
    if (!seenInCandidates.has(item.url.toLowerCase()) && !pickedUrls.has(item.url.toLowerCase())) {
      candidates.push(item);
      seenInCandidates.add(item.url.toLowerCase());
    }
  }

  // Pass 1: fill from unique platforms
  for (const item of candidates) {
    if (result.length >= MAX_SOURCES) break;
    if (pickedPlatforms.has(item.source)) continue;
    if (pickedUrls.has(item.url.toLowerCase())) continue;
    push(item);
  }

  // Pass 2: fill remaining slots from any platform
  if (result.length < MAX_SOURCES) {
    for (const item of candidates) {
      if (result.length >= MAX_SOURCES) break;
      if (pickedUrls.has(item.url.toLowerCase())) continue;
      push(item);
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Source selection pass — picks sources with full newsletter context
// ---------------------------------------------------------------------------

const SOURCE_SELECT_SYSTEM = `You are a link curator for Dojo Dispatch, a weekly Pokémon TCG newsletter.

Your job: pick the best 5 source links for each story in the newsletter. You see the FULL newsletter and ALL available items per story, so you can ensure diversity across the entire edition.

HARD RULES (violations = failure):
1. PINNED HIGHLIGHTS COME FIRST: Every URL in the story's "pinnedHighlightUrls" MUST appear in your picks for that story, in the same order, before any supporting sources. Never drop, reorder, or replace a pinned highlight — the editor already chose them.
2. PER-STORY PLATFORM MIX IS MANDATORY (for supporting picks): After the pinned highlights, if a story's remaining available items include multiple platforms, you MUST pick supporting sources from different platforms. Three YouTube links for the same story is NEVER acceptable when other platforms are available.
3. Pick up to 5 sources per story (pinned + supporting combined). Fewer only if the cluster has < 5 items with valid URLs.
4. GLOBAL CREATOR DIVERSITY: Don't feature the same creator more than twice in the entire newsletter. Pinned highlights count toward this total.
5. GLOBAL PLATFORM BALANCE: Count all your picks (pinned + supporting). If YouTube exceeds 40% of total picks, you MUST pick non-YouTube supporting sources for remaining stories where alternatives exist.
6. URLs must EXACTLY match the provided item URLs (copy-paste, don't modify)
7. NEVER pick items with empty URLs
8. UNDERREPRESENTED SOURCE BOOST: For supporting picks, slightly prefer links from TCGPlayer, PokemonCard.io, pokemon.com, and Limitless when they are available and relevant. These sources are often overlooked in favor of YouTube/Reddit but provide high-quality written analysis.

PLATFORM VALUE GUIDE — all platforms add unique value:
- YouTube: video walkthroughs, deck profiles, tournament coverage
- Reddit: community discussion, meta debate, player experiences, theory posts
- Limitless TCG: tournament data, standings, decklists
- PokéBeach/pokemon.com: official news, set reveals, articles
- TCGPlayer: in-depth strategy articles, buyer's guides, market analysis
- PokemonCard.io: meta reports, deck analysis, card reveals

A good story has: one VIDEO (YouTube) + one DISCUSSION (Reddit) + one REFERENCE (article/data) + extras from underrepresented sources. This gives readers multiple ways to engage with the topic.

Output format — respond with valid JSON:
{
  "picks": [
    {
      "clusterId": "cluster-id",
      "sources": [
        {"url": "exact-url", "reason": "why this adds unique value"}
      ]
    }
  ]
}`;

const SourcePickSchema = Schema.Struct({
  clusterId: Schema.String,
  sources: Schema.Array(Schema.Struct({
    reason: Schema.String,
    url: Schema.String,
  })),
});

const SourceSelectResponseSchema = Schema.Struct({
  picks: Schema.Array(SourcePickSchema),
});

function buildSourceSelectPrompt(
  sections: readonly { category: string; stories: readonly { clusterId?: string; headline: string }[] }[],
  clusterItemsMap: ReadonlyMap<string, readonly { source: string; sourceLabel: string; title: string; url: string }[]>,
  pinnedHighlights: ReadonlyMap<string, readonly string[]>,
): string {
  const storiesWithItems = sections.flatMap((section) =>
    section.stories.map((story) => ({
      availableItems: clusterItemsMap.get(story.clusterId ?? "") ?? [],
      category: section.category,
      clusterId: story.clusterId ?? "unknown",
      headline: story.headline,
      pinnedHighlightUrls: pinnedHighlights.get(story.clusterId ?? "") ?? [],
    })),
  );

  return `Here is the full newsletter with available source items per story. Pick up to 5 links for each, maximizing BOTH platform diversity and creator diversity across the entire newsletter.

IMPORTANT: For each story, I've listed the platform breakdown. If multiple platforms are available, you MUST pick from different platforms.

PINNED HIGHLIGHTS: Any URL in "pinnedHighlightUrls" was chosen by the editor as an anchor. You MUST include every pinned URL in your picks for that story, and they MUST appear first (in the order listed). Fill the remaining slots (up to 5 total per story) with supporting sources, applying diversity rules to the supporting picks.

${JSON.stringify(storiesWithItems.map((s) => {
    const platformCounts: Record<string, number> = {};
    for (const item of s.availableItems) {
      platformCounts[item.source] = (platformCounts[item.source] ?? 0) + 1;
    }
    return { ...s, platformSummary: platformCounts };
  }), null, 2)}

Remember: track your picks globally. If you've already linked 3 YouTube videos, prefer Reddit/PokéBeach/Limitless for the next story where those are available. Pinned highlights count toward the 5-source cap and toward global platform totals.`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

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
    const clusterMap = new Map(clusters.map((c) => [c.id, c]));

    // --- Pass 3a: Write editorial blurbs ---
    const prompt = buildPrompt(ranked, clusters, items, options?.creatorHistory);
    const raw = yield* gemini.generateJson({
      maxOutputTokens: 32768,
      model: "gemini-2.5-pro",
      prompt,
      systemPrompt: SYSTEM_PROMPT,
    });

    const geminiResponse = yield* Effect.mapError(
      Schema.decodeUnknown(GeminiWriteResponseSchema, { onExcessProperty: "ignore" })(raw),
      (e) => new GeminiParseError({ message: `Invalid write response: ${String(e)}` }),
    );

    // --- Pass 3b: Source selection with full newsletter context ---
    const clusterItemsMap = new Map<string, { source: string; sourceLabel: string; title: string; url: string }[]>();
    for (const section of geminiResponse.sections) {
      for (const story of section.stories) {
        if (!story.clusterId) continue;
        const cluster = clusterMap.get(story.clusterId);
        if (!cluster) continue;
        const storyItems = cluster.itemIndices
          .map((idx) => items[idx])
          .filter(Boolean)
          .filter((item) => item.url.length > 0)
          .map((item) => ({
            source: item.source,
            sourceLabel: item.sourceLabel ?? SOURCE_LABELS[item.source] ?? item.source,
            title: item.title,
            url: item.url,
          }));
        clusterItemsMap.set(story.clusterId, storyItems);
      }
    }

    const pinnedHighlights = new Map<string, readonly string[]>();
    for (const section of geminiResponse.sections) {
      for (const story of section.stories) {
        if (!story.clusterId) continue;
        const urls = (story.highlights ?? []).slice(0, 3).map((h) => h.url);
        if (urls.length > 0) pinnedHighlights.set(story.clusterId, urls);
      }
    }

    const sourcePrompt = buildSourceSelectPrompt(geminiResponse.sections, clusterItemsMap, pinnedHighlights);
    const sourceRaw = yield* gemini.generateJson({
      maxOutputTokens: 16384,
      model: "gemini-2.5-flash",
      prompt: sourcePrompt,
      systemPrompt: SOURCE_SELECT_SYSTEM,
    });

    const sourceResponse = yield* Effect.mapError(
      Schema.decodeUnknown(SourceSelectResponseSchema)(sourceRaw),
      (e) => new GeminiParseError({ message: `Invalid source-select response: ${String(e)}` }),
    );

    // Build lookup: clusterId → picked URLs
    const pickedByCluster = new Map(
      sourceResponse.picks.map((p) => [p.clusterId, p.sources]),
    );

    // --- Merge: attach sources to stories, preserving editor highlights ---
    const sections = geminiResponse.sections.map((section) => {
      const stories = section.stories.map((story) => {
        const clusterRealItems: NewsletterItem[] = story.clusterId
          ? (clusterMap.get(story.clusterId)?.itemIndices.map((idx) => items[idx]).filter(Boolean) ?? [])
          : [];
        const picked = story.clusterId
          ? pickedByCluster.get(story.clusterId)
          : undefined;

        const editorHighlights = (story.highlights ?? []).slice(0, 3);
        const pinnedUrls = editorHighlights.map((h) => h.url);

        const sources = selectTopSources(
          picked?.map((p) => ({ reason: p.reason, url: p.url })),
          clusterRealItems,
          pinnedUrls,
        );

        // Keep only highlights whose URL survived into the final sources list
        const finalHighlightUrls = new Set(sources.map((s) => s.url.toLowerCase()));
        const highlights = editorHighlights.filter((h) => finalHighlightUrls.has(h.url.toLowerCase()));

        return {
          blurb: story.blurb,
          headline: story.headline,
          ...(highlights.length > 0 ? { highlights } : {}),
          ...(story.imageUrl ? { imageUrl: story.imageUrl } : {}),
          sources,
        };
      });

      return {
        category: section.category,
        emoji: section.emoji,
        stories,
      };
    });

    const editionId = new Date().toISOString().slice(0, 10);

    return {
      generatedAt: new Date().toISOString(),
      id: editionId,
      intro: geminiResponse.intro,
      sections,
    };
  });

