/**
 * Pass 3: Write — generates editorial blurbs for the newsletter.
 *
 * Uses Gemini Pro for higher-quality creative writing. Takes ranked stories
 * with their source items and produces the final NewsletterEdition with
 * punchy headlines, 2-3 sentence blurbs, and source links.
 */
import { Data, Effect, Schema } from "effect";

import type { NewsletterItem } from "../adapters/newsletter-item.js";
import type { CreatorAppearance } from "../editions/creator-history.js";
import type {
  GeminiRankedSource,
  GeminiWriteStory,
  NewsletterEdition,
  RankedStory,
  StoryCluster,
  StorySource,
} from "./types.js";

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
        sourceLabel: itemLabel(item),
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
  "pokegym": "PokéGym",
  "pokemon.com": "Pokémon.com",
  "pokemoncard": "PokémonCard.io",
  "reddit": "r/pkmntcg",
  "rss": "RSS",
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
const MAX_HIGHLIGHTS = 3;
const MAX_CREATOR_LINKS = 2;
const IMAGE_ANCHOR_REASON = "Story image source anchors this item";
const YOUTUBE_CAP_NUMERATOR = 2;
const YOUTUBE_CAP_DENOMINATOR = 5;
const WRITTEN_SOURCE_PRIORITY: ReadonlySet<string> = new Set([
  "limitless",
  "pokemon.com",
  "pokemoncard",
  "tcgplayer",
]);

export interface EditionSourceSelectionResult {
  readonly allowedOverage: SourceSelectionAllowedOverage;
  readonly stories: readonly SourceSelectionStoryResult[];
  readonly warnings: readonly string[];
}

export interface SourceMixViolation {
  readonly actual: number;
  readonly kind: "creator-limit" | "youtube-cap";
  readonly limit: number;
  readonly message: string;
  readonly subject: string;
}

export interface SourceSelectionAllowedOverage {
  readonly creators: readonly string[];
  readonly youtube: boolean;
}

export interface SourceSelectionStoryInput {
  readonly clusterId: string;
  readonly items: readonly NewsletterItem[];
  readonly llmRanked?: readonly GeminiRankedSource[];
  readonly pinnedUrls?: readonly string[];
}

export interface SourceSelectionStoryResult {
  readonly clusterId: string;
  readonly sources: readonly StorySource[];
}

export interface ValidateSourceMixOptions {
  readonly allowCreatorOverage?: readonly string[];
  readonly allowYouTubeOverage?: boolean;
}

export interface WriteEditionOptions {
  readonly creatorHistory?: readonly CreatorAppearance[];
}

interface EditionStats {
  readonly creatorCounts: ReadonlyMap<string, number>;
  readonly total: number;
  readonly youtube: number;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

interface SelectedSource {
  allowCreatorOverage: boolean;
  readonly item: NewsletterItem;
  readonly label: string;
  readonly pinned: boolean;
}

// ---------------------------------------------------------------------------
// Edition-level source mix enforcement
// ---------------------------------------------------------------------------

interface StorySelectionState {
  readonly clusterId: string;
  readonly hasNonYouTubeCandidate: boolean;
  readonly orderedCandidates: readonly NewsletterItem[];
  selected: SelectedSource[];
}

export class SourceMixError extends Data.TaggedError("SourceMixError")<{
  readonly message: string;
  readonly totalLinks: number;
  readonly violations: readonly string[];
  readonly youtubeLinks: number;
}> {}

export function selectSourcesForEdition(
  inputs: readonly SourceSelectionStoryInput[],
): EditionSourceSelectionResult {
  const states: StorySelectionState[] = inputs.map((input) => {
    const validItems = input.items.filter(isValidUrlItem);
    const itemsByUrl = new Map(validItems.map((item) => [item.url.toLowerCase(), item]));
    const resolvedPins = resolvePinnedUrls(input.pinnedUrls, itemsByUrl);
    const pinnedUrls = new Set(resolvedPins.map((url) => url.toLowerCase()));
    const baseSources = selectTopSources(input.llmRanked, input.items, resolvedPins);
    const orderedCandidates = buildOrderedCandidates(input.llmRanked, validItems);
    const hasNonYouTubeCandidate = orderedCandidates.some((item) => !isYouTubeItem(item));
    const selected: SelectedSource[] = [];

    for (const source of baseSources) {
      const item = itemsByUrl.get(source.url.toLowerCase());
      if (!item) continue;
      selected.push(selectedFromItem(item, pinnedUrls.has(item.url.toLowerCase())));
    }

    return {
      clusterId: input.clusterId,
      hasNonYouTubeCandidate,
      orderedCandidates,
      selected,
    };
  });

  applyWrittenPreference(states);
  enforceSourceMix(states);

  const finalStats = computeEditionStats(states);
  const allSelected = states.flatMap((story) => story.selected);
  const warnings: string[] = [];
  const allowedCreators: string[] = [];

  for (const [creatorKey, count] of finalStats.creatorCounts.entries()) {
    if (count <= MAX_CREATOR_LINKS) continue;
    const occurrences = allSelected.filter(
      (source) => creatorIdentity(source.label, source.item.url) === creatorKey,
    );
    const unavoidable = occurrences.every(
      (source) => source.pinned || source.allowCreatorOverage,
    );
    if (!unavoidable) continue;
    allowedCreators.push(creatorKey);
    const pinnedCount = occurrences.filter((source) => source.pinned).length;
    warnings.push(
      pinnedCount > 0
        ? `Creator "${creatorKey}" appears ${String(count)} times (limit ${String(MAX_CREATOR_LINKS)}); pinned highlights or no eligible alternative force overage.`
        : `Creator "${creatorKey}" appears ${String(count)} times (limit ${String(MAX_CREATOR_LINKS)}); no eligible alternative available.`,
    );
  }

  const overYouTube = youtubeExceedsCap(finalStats.total, finalStats.youtube);
  let allowedYouTube = false;
  if (overYouTube) {
    const remainingYouTube = states.flatMap((story) =>
      story.selected
        .filter((source) => isYouTubeItem(source.item))
        .map((source) => ({
          hasNonYouTubeCandidate: story.hasNonYouTubeCandidate,
          source,
          storySize: story.selected.length,
        })),
    );
    const unavoidable = remainingYouTube.every(
      ({ hasNonYouTubeCandidate, source, storySize }) =>
        source.pinned || !hasNonYouTubeCandidate || storySize === 1,
    );
    if (unavoidable) {
      allowedYouTube = true;
      warnings.push(
        `YouTube is ${String(finalStats.youtube)} of ${String(finalStats.total)} links (40% cap); pinned highlights, YouTube-only stories, or single-source stories force overage.`,
      );
    }
  }

  return {
    allowedOverage: {
      creators: allowedCreators,
      youtube: allowedYouTube,
    },
    stories: states.map((story) => ({
      clusterId: story.clusterId,
      sources: story.selected.map((source) => ({
        label: source.label,
        title: source.item.title,
        url: source.item.url,
      })),
    })),
    warnings,
  };
}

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
      label: itemLabel(item),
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
  const candidates = buildOrderedCandidates(llmRanked, validItems).filter(
    (item) => !pickedUrls.has(item.url.toLowerCase()),
  );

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

export function sourceMixErrorForEdition(
  edition: NewsletterEdition,
  options: ValidateSourceMixOptions = {},
): SourceMixError | undefined {
  const violations = validateEditionSourceMix(edition, options);
  if (violations.length === 0) return undefined;
  const stats = editionStatsFromStories(edition);
  return new SourceMixError({
    message: violations.map((violation) => violation.message).join(" "),
    totalLinks: stats.total,
    violations: violations.map((violation) => violation.message),
    youtubeLinks: stats.youtube,
  });
}

export function validateEditionOrFail(
  edition: NewsletterEdition,
  options: ValidateSourceMixOptions = {},
): Effect.Effect<NewsletterEdition, SourceMixError> {
  return Effect.gen(function* () {
    const error = sourceMixErrorForEdition(edition, options);
    if (error) return yield* Effect.fail(error);
    return edition;
  });
}

export function validateEditionSourceMix(
  edition: NewsletterEdition,
  options: ValidateSourceMixOptions = {},
): readonly SourceMixViolation[] {
  const stats = editionStatsFromStories(edition);
  const violations: SourceMixViolation[] = [];

  if (youtubeExceedsCap(stats.total, stats.youtube) && !options.allowYouTubeOverage) {
    violations.push({
      actual: stats.total === 0 ? 0 : Math.round((stats.youtube / stats.total) * 100),
      kind: "youtube-cap",
      limit: (YOUTUBE_CAP_NUMERATOR / YOUTUBE_CAP_DENOMINATOR) * 100,
      message: `YouTube links (${String(stats.youtube)}/${String(stats.total)}) exceed the 40% cap.`,
      subject: "YouTube",
    });
  }

  const allowedCreators = new Set(options.allowCreatorOverage ?? []);
  for (const [creatorKey, count] of stats.creatorCounts.entries()) {
    if (count > MAX_CREATOR_LINKS && !allowedCreators.has(creatorKey)) {
      violations.push({
        actual: count,
        kind: "creator-limit",
        limit: MAX_CREATOR_LINKS,
        message: `Creator "${creatorKey}" appears ${String(count)} times (limit ${String(MAX_CREATOR_LINKS)}).`,
        subject: creatorKey,
      });
    }
  }

  return violations;
}

function applyWrittenPreference(states: readonly StorySelectionState[]): void {
  for (const story of states) {
    for (let step = 0; step < MAX_SOURCES; step += 1) {
      const targetIndex = findWrittenTargetIndex(story);
      if (targetIndex < 0) break;
      const target = story.selected[targetIndex];
      if (!target) break;
      const { creatorCounts } = computeEditionStats(states);
      const replacement = findReplacementCandidate(story, creatorCounts, target, {
        requireBoostedWritten: true,
        requireNewPlatform: true,
      });
      if (!replacement) break;
      story.selected[targetIndex] = selectedFromItem(replacement, false);
    }
  }
}

function buildOrderedCandidates(
  llmRanked: readonly GeminiRankedSource[] | undefined,
  validItems: readonly NewsletterItem[],
): NewsletterItem[] {
  const itemsByUrl = new Map(validItems.map((item) => [item.url.toLowerCase(), item]));
  const ordered: NewsletterItem[] = [];
  const seen = new Set<string>();

  if (llmRanked && llmRanked.length > 0) {
    for (const ranked of llmRanked) {
      if (!ranked.url) continue;
      const url = ranked.url.toLowerCase();
      const item = itemsByUrl.get(url);
      if (item && !seen.has(url)) {
        ordered.push(item);
        seen.add(url);
      }
    }
  }

  for (const item of validItems) {
    const url = item.url.toLowerCase();
    if (!seen.has(url)) {
      ordered.push(item);
      seen.add(url);
    }
  }

  return ordered;
}

function candidateWithinCreatorLimit(
  item: NewsletterItem,
  creatorCounts: ReadonlyMap<string, number>,
  removingKey: string,
): boolean {
  const key = creatorIdentity(itemLabel(item), item.url);
  const current = creatorCounts.get(key) ?? 0;
  const effectiveCount = key === removingKey ? current - 1 : current;
  return effectiveCount < MAX_CREATOR_LINKS;
}

function computeEditionStats(states: readonly StorySelectionState[]): EditionStats {
  let total = 0;
  let youtube = 0;
  const creatorCounts = new Map<string, number>();

  for (const story of states) {
    for (const source of story.selected) {
      total += 1;
      if (isYouTubeItem(source.item)) youtube += 1;
      const key = creatorIdentity(source.label, source.item.url);
      creatorCounts.set(key, (creatorCounts.get(key) ?? 0) + 1);
    }
  }

  return { creatorCounts, total, youtube };
}

function creatorIdentity(label: string, url: string): string {
  if (isGenericCreatorLabel(label)) {
    return `${label.trim().toLowerCase()}:${url.toLowerCase()}`;
  }
  return label;
}

function dropOneYouTube(states: readonly StorySelectionState[]): boolean {
  for (let storyIndex = states.length - 1; storyIndex >= 0; storyIndex -= 1) {
    const story = states[storyIndex];
    if (!story || !story.hasNonYouTubeCandidate || story.selected.length <= 1) continue;
    for (let index = story.selected.length - 1; index >= 0; index -= 1) {
      const source = story.selected[index];
      if (!source || source.pinned || !isYouTubeItem(source.item)) continue;
      story.selected.splice(index, 1);
      return true;
    }
  }
  return false;
}

function editionStatsFromStories(edition: NewsletterEdition): EditionStats {
  let total = 0;
  let youtube = 0;
  const creatorCounts = new Map<string, number>();

  for (const section of edition.sections) {
    for (const story of section.stories) {
      for (const source of story.sources) {
        total += 1;
        if (isYouTubeStorySource(source)) youtube += 1;
        const key = creatorIdentity(source.label, source.url);
        creatorCounts.set(key, (creatorCounts.get(key) ?? 0) + 1);
      }
    }
  }

  return { creatorCounts, total, youtube };
}

function enforceCreatorLimit(states: readonly StorySelectionState[]): boolean {
  let changed = false;
  const maxIterations = states.reduce((sum, story) => sum + story.selected.length, 0) * 4 + 16;
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    const { creatorCounts } = computeEditionStats(states);
    let targetStory: StorySelectionState | undefined;
    let targetIndex = -1;

    for (let storyIndex = states.length - 1; storyIndex >= 0; storyIndex -= 1) {
      const story = states[storyIndex];
      if (!story) continue;
      for (let index = story.selected.length - 1; index >= 0; index -= 1) {
        const source = story.selected[index];
        if (!source || source.pinned || source.allowCreatorOverage) continue;
        const key = creatorIdentity(source.label, source.item.url);
        if ((creatorCounts.get(key) ?? 0) <= MAX_CREATOR_LINKS) continue;
        targetStory = story;
        targetIndex = index;
        break;
      }
      if (targetStory) break;
    }

    if (!targetStory) return changed;
    const excess = targetStory.selected[targetIndex];
    if (!excess) return changed;
    const replacement = findReplacementCandidate(targetStory, creatorCounts, excess);
    if (replacement) {
      targetStory.selected[targetIndex] = selectedFromItem(replacement, false);
      changed = true;
    } else {
      excess.allowCreatorOverage = true;
    }
  }
  return changed;
}

function enforceSourceMix(states: readonly StorySelectionState[]): void {
  const maxOuterIterations = states.reduce((sum, story) => sum + story.selected.length, 0) * 4 + 32;
  for (let iteration = 0; iteration < maxOuterIterations; iteration += 1) {
    for (const story of states) {
      for (const source of story.selected) {
        source.allowCreatorOverage = false;
      }
    }
    const creatorChanged = enforceCreatorLimit(states);
    const youtubeChanged = enforceYouTubeCap(states);
    if (!creatorChanged && !youtubeChanged) return;
  }
}

function enforceYouTubeCap(states: readonly StorySelectionState[]): boolean {
  let changed = false;
  const maxIterations = states.reduce((sum, story) => sum + story.selected.length, 0) * 4 + 16;
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    const stats = computeEditionStats(states);
    if (!youtubeExceedsCap(stats.total, stats.youtube)) return changed;
    if (swapYouTubeForAlternative(states, stats.creatorCounts)) {
      changed = true;
      continue;
    }
    if (dropOneYouTube(states)) {
      changed = true;
      continue;
    }
    return changed;
  }
  return changed;
}

function findReplacementCandidate(
  story: StorySelectionState,
  creatorCounts: ReadonlyMap<string, number>,
  removingSource: SelectedSource,
  options?: {
    readonly requireBoostedWritten?: boolean;
    readonly requireNewPlatform?: boolean;
    readonly requireNonYouTube?: boolean;
  },
): NewsletterItem | undefined {
  const selectedUrls = selectedUrlSet(story);
  const removingKey = creatorIdentity(removingSource.label, removingSource.item.url);
  const eligible = story.orderedCandidates.filter((item) => {
    if (selectedUrls.has(item.url.toLowerCase())) return false;
    if (options?.requireNonYouTube && isYouTubeItem(item)) return false;
    if (options?.requireBoostedWritten && !isBoostedWrittenItem(item)) return false;
    return candidateWithinCreatorLimit(item, creatorCounts, removingKey);
  });
  if (eligible.length === 0) return undefined;

  const existingPlatforms = new Set(
    story.selected
      .filter((source) => source !== removingSource)
      .map((source) => source.item.source),
  );
  const newPlatform = eligible.filter((item) => !existingPlatforms.has(item.source));
  if (newPlatform.length === 0 && options?.requireNewPlatform) {
    return undefined;
  }

  let pool = newPlatform.length > 0 ? newPlatform : eligible;
  if (!options?.requireNonYouTube) {
    const nonYouTube = pool.filter((item) => !isYouTubeItem(item));
    if (nonYouTube.length > 0) pool = nonYouTube;
  }

  if (options?.requireBoostedWritten) return pool[0];
  const boosted = pool.find((item) => isBoostedWrittenItem(item));
  return boosted ?? pool[0];
}

function findWrittenTargetIndex(story: StorySelectionState): number {
  for (let index = story.selected.length - 1; index >= 0; index -= 1) {
    const source = story.selected[index];
    if (!source || source.pinned) continue;
    if (!isBoostedWrittenItem(source.item) && !isYouTubeItem(source.item)) return index;
  }
  for (let index = story.selected.length - 1; index >= 0; index -= 1) {
    const source = story.selected[index];
    if (!source || source.pinned) continue;
    if (!isBoostedWrittenItem(source.item)) return index;
  }
  return -1;
}

function isBoostedWrittenItem(item: NewsletterItem): boolean {
  return WRITTEN_SOURCE_PRIORITY.has(item.source);
}

function isGenericCreatorLabel(label: string): boolean {
  const normalized = label.trim().toLowerCase();
  return normalized === "youtube" || normalized === "twitter";
}

function isValidUrlItem(item: NewsletterItem): boolean {
  return item.url.length > 0;
}

function isYouTubeItem(item: NewsletterItem): boolean {
  return isYouTubeSourceLike(itemLabel(item), item.url);
}

function isYouTubeSourceLike(label: string, url: string): boolean {
  const normalizedLabel = label.trim().toLowerCase();
  if (normalizedLabel === "youtube" || normalizedLabel.endsWith("(youtube)")) {
    return true;
  }
  if (!URL.canParse(url)) return false;
  const hostname = new URL(url).hostname.toLowerCase().replace(/\.+$/, "");
  return (
    hostname === "youtube.com" ||
    hostname.endsWith(".youtube.com") ||
    hostname === "youtu.be" ||
    hostname.endsWith(".youtu.be")
  );
}

function isYouTubeStorySource(source: StorySource): boolean {
  return isYouTubeSourceLike(source.label, source.url);
}

function itemLabel(item: NewsletterItem): string {
  const sourceLabel = item.sourceLabel?.trim();
  if (sourceLabel && !isGenericCreatorLabel(sourceLabel)) return sourceLabel;
  const creatorName = item.creatorName?.trim();
  if (creatorName && item.source === "youtube") {
    return `${creatorName} (YouTube)`;
  }
  if (creatorName && item.source === "twitter") {
    return `${creatorName} (Twitter)`;
  }
  if (sourceLabel) return sourceLabel;
  return SOURCE_LABELS[item.source] ?? item.source;
}

function resolvePinnedUrls(
  pinnedUrls: readonly string[] | undefined,
  itemsByUrl: ReadonlyMap<string, NewsletterItem>,
): readonly string[] {
  if (!pinnedUrls || pinnedUrls.length === 0) return [];
  const resolved: string[] = [];
  const seen = new Set<string>();
  for (const url of pinnedUrls) {
    if (resolved.length >= MAX_SOURCES) break;
    const key = url.toLowerCase();
    if (seen.has(key)) continue;
    const item = itemsByUrl.get(key);
    if (item) {
      seen.add(key);
      resolved.push(item.url);
    }
  }
  return resolved;
}

function selectedFromItem(item: NewsletterItem, pinned: boolean): SelectedSource {
  return {
    allowCreatorOverage: false,
    item,
    label: itemLabel(item),
    pinned,
  };
}

function selectedUrlSet(story: StorySelectionState): Set<string> {
  return new Set(story.selected.map((source) => source.item.url.toLowerCase()));
}

function swapYouTubeForAlternative(
  states: readonly StorySelectionState[],
  creatorCounts: ReadonlyMap<string, number>,
): boolean {
  for (const story of states) {
    if (!story.hasNonYouTubeCandidate) continue;
    for (let index = story.selected.length - 1; index >= 0; index -= 1) {
      const source = story.selected[index];
      if (!source || source.pinned || !isYouTubeItem(source.item)) continue;
      const replacement = findReplacementCandidate(story, creatorCounts, source, {
        requireNonYouTube: true,
      });
      if (replacement) {
        story.selected[index] = selectedFromItem(replacement, false);
        return true;
      }
    }
  }
  return false;
}

function youtubeExceedsCap(total: number, youtube: number): boolean {
  return total > 0 && youtube * YOUTUBE_CAP_DENOMINATOR > total * YOUTUBE_CAP_NUMERATOR;
}

// ---------------------------------------------------------------------------
// Source selection pass — picks sources with full newsletter context
// ---------------------------------------------------------------------------

const SOURCE_SELECT_SYSTEM = `You are a link curator for Dojo Dispatch, a weekly Pokémon TCG newsletter.

Your job: pick the best 5 source links for each story in the newsletter. You see the FULL newsletter and ALL available items per story, so you can ensure diversity across the entire edition.

HARD RULES (violations = failure):
1. PINNED HIGHLIGHTS COME FIRST: Every URL in the story's "pinnedHighlightUrls" MUST appear in your picks for that story, in the same order, before any supporting sources. Never drop, reorder, or replace a pinned highlight — the editor already chose them.
2. PER-STORY PLATFORM MIX IS MANDATORY (for supporting picks): After the pinned highlights, if a story's remaining available items include multiple platforms, you MUST pick supporting sources from different platforms. Three YouTube links for the same story is NEVER acceptable when other platforms are available.
3. Pick up to 5 sources per story (pinned + supporting combined). Fewer is fine when the cluster has fewer valid items or the global balance rules leave no eligible alternative.
4. GLOBAL CREATOR DIVERSITY: Don't feature the same creator more than twice in the entire newsletter. Pinned highlights count toward this total.
5. GLOBAL PLATFORM BALANCE: Count all your picks (pinned + supporting). YouTube must not exceed 40% of total picks. Pick non-YouTube supporting sources for remaining stories where alternatives exist; when none exist, leave slots open rather than padding with YouTube.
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

function resolveStoryHighlights(
  story: Pick<GeminiWriteStory, "highlights" | "imageUrl">,
  clusterItems: readonly NewsletterItem[],
): readonly { reason: string; url: string }[] {
  const explicit = (story.highlights ?? [])
    .slice(0, MAX_HIGHLIGHTS)
    .map((highlight) => ({ reason: highlight.reason, url: highlight.url }));
  if (explicit.length > 0 || !story.imageUrl) return explicit;

  const imageAnchor = clusterItems.find(
    (item) => item.url.length > 0 && item.imageUrl === story.imageUrl,
  );
  if (!imageAnchor) return explicit;
  return [{ reason: IMAGE_ANCHOR_REASON, url: imageAnchor.url }];
}

export const writeEdition = (
  ranked: RankedStory[],
  clusters: StoryCluster[],
  items: NewsletterItem[],
  options?: WriteEditionOptions,
): Effect.Effect<
  NewsletterEdition,
  GeminiApiError | GeminiAuthError | GeminiParseError | SourceMixError,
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
            sourceLabel: itemLabel(item),
            title: item.title,
            url: item.url,
          }));
        clusterItemsMap.set(story.clusterId, storyItems);
      }
    }

    const effectiveHighlights = new Map<object, readonly { reason: string; url: string }[]>();
    for (const section of geminiResponse.sections) {
      for (const story of section.stories) {
        if (!story.clusterId) continue;
        const cluster = clusterMap.get(story.clusterId);
        if (!cluster) continue;
        const clusterItems = cluster.itemIndices
          .map((idx) => items[idx])
          .filter((item): item is NewsletterItem => item !== undefined);
        effectiveHighlights.set(story, resolveStoryHighlights(story, clusterItems));
      }
    }

    const pinnedHighlights = new Map<string, readonly string[]>();
    for (const section of geminiResponse.sections) {
      for (const story of section.stories) {
        if (!story.clusterId) continue;
        const urls = (effectiveHighlights.get(story) ?? []).map((h) => h.url);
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
    const storyInputs = geminiResponse.sections.flatMap((section) =>
      section.stories.map((story) => {
        const clusterRealItems: NewsletterItem[] = story.clusterId
          ? (clusterMap.get(story.clusterId)?.itemIndices.map((idx) => items[idx]).filter(Boolean) ?? [])
          : [];
        const picked = story.clusterId ? pickedByCluster.get(story.clusterId) : undefined;
        const editorHighlights = effectiveHighlights.get(story) ?? [];

        return {
          clusterId: story.clusterId ?? "",
          items: clusterRealItems,
          llmRanked: picked?.map((p) => ({ reason: p.reason, url: p.url })),
          pinnedUrls: editorHighlights.map((h) => h.url),
        };
      }),
    );

    const selection = selectSourcesForEdition(storyInputs);
    for (const warning of selection.warnings) {
      yield* Effect.logWarning(warning);
    }

    let storyCursor = 0;
    const sections = geminiResponse.sections.map((section) => {
      const stories = section.stories.map((story) => {
        const selectedStory = selection.stories[storyCursor];
        storyCursor += 1;
        const sources = selectedStory ? [...selectedStory.sources] : [];
        const editorHighlights = effectiveHighlights.get(story) ?? [];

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
    const edition: NewsletterEdition = {
      generatedAt: new Date().toISOString(),
      id: editionId,
      intro: geminiResponse.intro,
      sections,
    };

    return yield* validateEditionOrFail(edition, {
      allowCreatorOverage: selection.allowedOverage.creators,
      allowYouTubeOverage: selection.allowedOverage.youtube,
    });
  });

