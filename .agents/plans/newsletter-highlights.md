# Newsletter Highlights — Implementation Plan

**Spec:** `~/.copilot/session-state/72f7ab60-1f3d-4807-aeb3-2a2740402ed4/files/spec-newsletter-highlights.md`
**Branch:** `feat/newsletter-highlights` (to be created)

---

## Task 1: Adding `highlights` to Firestore edition schemas

Two Firestore schemas describe the edition document — one write-side (`apps/ingest/src/editions/store.ts`) and one read-side (`packages/db/src/newsletter-schema.ts`). Both need the optional `highlights` field added at the story level. The `title` field on `SourceSchema` in the read schema is currently `S.optional(S.String)` — leave that alone (unrelated).

### Edit 1.1: Add `highlights` to ingest EditionDocument type + schema

**File:** `apps/ingest/src/editions/store.ts`

old_str:
```
    readonly stories: readonly {
      readonly blurb: string;
      readonly headline: string;
      readonly imageUrl?: null | string;
      readonly sources: readonly {
        readonly label: string;
        readonly title: string;
        readonly url: string;
      }[];
    }[];
```
new_str:
```
    readonly stories: readonly {
      readonly blurb: string;
      readonly headline: string;
      readonly highlights?: readonly {
        readonly reason: string;
        readonly url: string;
      }[];
      readonly imageUrl?: null | string;
      readonly sources: readonly {
        readonly label: string;
        readonly title: string;
        readonly url: string;
      }[];
    }[];
```

### Edit 1.2: Add `highlights` to ingest EditionDocumentSchema

**File:** `apps/ingest/src/editions/store.ts`

old_str:
```
    stories: Schema.Array(Schema.Struct({
      blurb: Schema.String,
      headline: Schema.String,
      imageUrl: Schema.optional(Schema.String),
      sources: Schema.Array(Schema.Struct({
        label: Schema.String,
        title: Schema.String,
        url: Schema.String,
      })),
    })),
```
new_str:
```
    stories: Schema.Array(Schema.Struct({
      blurb: Schema.String,
      headline: Schema.String,
      highlights: Schema.optional(Schema.Array(Schema.Struct({
        reason: Schema.String,
        url: Schema.String,
      }))),
      imageUrl: Schema.optional(Schema.String),
      sources: Schema.Array(Schema.Struct({
        label: Schema.String,
        title: Schema.String,
        url: Schema.String,
      })),
    })),
```

### Edit 1.3: Add `highlights` to `packages/db` read-side schema

**File:** `packages/db/src/newsletter-schema.ts`

old_str:
```
const StorySchema = S.Struct({
  blurb: S.String,
  headline: S.String,
  sources: S.Array(SourceSchema),
});
```
new_str:
```
const HighlightSchema = S.Struct({
  reason: S.String,
  url: S.String,
});

const StorySchema = S.Struct({
  blurb: S.String,
  headline: S.String,
  highlights: S.optional(S.Array(HighlightSchema)),
  sources: S.Array(SourceSchema),
});
```

### Test: verify schemas round-trip

**File:** add cases to `apps/ingest/src/summarize/types.test.ts` — see Task 2 (schema tests live there). For the two Firestore schemas, add a new test file:

**File (new):** `packages/db/src/newsletter-schema.test.ts`

```ts
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { NewsletterEditionDocSchema } from "./newsletter-schema.js";

describe("NewsletterEditionDocSchema", () => {
  const baseEdition = {
    generatedAt: "2026-07-13T12:00:00Z",
    id: "2026-07-13",
    intro: "Test intro.",
    sections: [
      {
        category: "news",
        emoji: "📰",
        stories: [
          {
            blurb: "Test blurb.",
            headline: "Test Headline",
            sources: [{ label: "PokéBeach", title: "Article", url: "https://pokebeach.com/x" }],
          },
        ],
      },
    ],
    status: "draft" as const,
  };

  it("decodes an edition without highlights (backward compat)", async () => {
    const result = await Effect.runPromise(Schema.decodeUnknown(NewsletterEditionDocSchema)(baseEdition));
    expect(result.sections[0].stories[0].highlights).toBeUndefined();
  });

  it("decodes an edition with highlights", async () => {
    const withHighlights = {
      ...baseEdition,
      sections: [{
        ...baseEdition.sections[0],
        stories: [{
          ...baseEdition.sections[0].stories[0],
          highlights: [{ reason: "editor pick", url: "https://pokebeach.com/x" }],
        }],
      }],
    };
    const result = await Effect.runPromise(Schema.decodeUnknown(NewsletterEditionDocSchema)(withHighlights));
    expect(result.sections[0].stories[0].highlights).toHaveLength(1);
    expect(result.sections[0].stories[0].highlights?.[0].url).toBe("https://pokebeach.com/x");
  });
});
```

Run:
```bash
pnpm --filter @pokedojo/db test -- newsletter-schema
pnpm --filter @pokedojo/ingest typecheck
```

### Commit

```bash
git commit -m "feat(newsletter): add optional highlights field to edition schemas"
```

---

## Task 2: Adding `highlights` to ingest write-response + edition types

The Pass 3a Gemini response schema (`GeminiWriteStorySchema`) needs a new optional `highlights` array. The final `EditorialStory` in the newsletter (`NewsletterEditionSchema`) needs the same field so it flows through to `curate-newsletter.ts` → `EditionDocument`.

### Edit 2.1: Add `HighlightSchema` + `highlights` to `EditorialStory`

**File:** `apps/ingest/src/summarize/types.ts`

old_str:
```
/** A source link within an editorial story */
export const StorySourceSchema = S.Struct({
  /** Display label (e.g., "PokéBeach", "r/pkmntcg", "YouTube") */
  label: S.String,
  /** Original item title */
  title: S.String,
  /** Link URL */
  url: S.String,
});

export type StorySource = S.Schema.Type<typeof StorySourceSchema>;

/** A single editorial story in the newsletter */
export const EditorialStorySchema = S.Struct({
  /** 2-3 sentence editorial blurb */
  blurb: S.String,
  /** Punchy 5-10 word headline */
  headline: S.String,
  /** Optional image URL (best from the cluster) */
  imageUrl: S.optional(S.NullOr(S.String)),
  /** Source links */
  sources: S.Array(StorySourceSchema),
});
```
new_str:
```
/** A source link within an editorial story */
export const StorySourceSchema = S.Struct({
  /** Display label (e.g., "PokéBeach", "r/pkmntcg", "YouTube") */
  label: S.String,
  /** Original item title */
  title: S.String,
  /** Link URL */
  url: S.String,
});

export type StorySource = S.Schema.Type<typeof StorySourceSchema>;

/** Editor-picked anchor link for a story (max 3 per story) */
export const StoryHighlightSchema = S.Struct({
  /** Non-rendered chain-of-thought debug field */
  reason: S.String,
  /** Must match a URL in the story's sources array */
  url: S.String,
});

export type StoryHighlight = S.Schema.Type<typeof StoryHighlightSchema>;

/** A single editorial story in the newsletter */
export const EditorialStorySchema = S.Struct({
  /** 2-3 sentence editorial blurb */
  blurb: S.String,
  /** Punchy 5-10 word headline */
  headline: S.String,
  /** Editor-picked anchor links (0..3). Absent = aggregate story. */
  highlights: S.optional(S.Array(StoryHighlightSchema)),
  /** Optional image URL (best from the cluster) */
  imageUrl: S.optional(S.NullOr(S.String)),
  /** Source links */
  sources: S.Array(StorySourceSchema),
});
```

### Edit 2.2: Add `highlights` to `GeminiWriteStorySchema` (Pass 3a raw response)

**File:** `apps/ingest/src/summarize/types.ts`

old_str:
```
/** Raw story from Gemini — headline + blurb + optional top sources */
export const GeminiWriteStorySchema = S.Struct({
  /** 2-3 sentence editorial blurb */
  blurb: S.String,
  /** Cluster ID this story was generated from */
  clusterId: S.optional(S.String),
  /** Punchy 5-10 word headline */
  headline: S.String,
  /** Optional image URL (best from the cluster) */
  imageUrl: S.optional(S.NullOr(S.String)),
  /** LLM-ranked top sources (max 3) — matched against real cluster items */
  topSources: S.optional(S.Array(GeminiRankedSourceSchema)),
});
```
new_str:
```
/** Raw story from Gemini — headline + blurb + optional highlights */
export const GeminiWriteStorySchema = S.Struct({
  /** 2-3 sentence editorial blurb */
  blurb: S.String,
  /** Cluster ID this story was generated from */
  clusterId: S.optional(S.String),
  /** Punchy 5-10 word headline */
  headline: S.String,
  /** Writer-chosen anchor URLs (0..3) — must match real cluster item URLs */
  highlights: S.optional(S.Array(GeminiRankedSourceSchema)),
  /** Optional image URL (best from the cluster) */
  imageUrl: S.optional(S.NullOr(S.String)),
  /** DEPRECATED: no longer produced by Pass 3a. Kept for backward compat with old responses. */
  topSources: S.optional(S.Array(GeminiRankedSourceSchema)),
});
```

### Test: extend `types.test.ts` with highlight cases

**File:** `apps/ingest/src/summarize/types.test.ts`

old_str:
```
describe("GeminiWriteResponseSchema with topSources", () => {
```
new_str:
```
describe("GeminiWriteResponseSchema with highlights", () => {
  it("should decode a write response that includes highlights", async () => {
    const raw = {
      generatedAt: "2026-07-13T12:00:00Z",
      id: "2026-07-13",
      intro: "A big week.",
      sections: [
        {
          category: "strategy",
          emoji: "🎯",
          stories: [
            {
              blurb: "Gardevoir adapts.",
              headline: "Gardevoir Keeps Winning",
              highlights: [
                { reason: "editor anchor", url: "https://youtube.com/watch?v=1" },
              ],
            },
          ],
        },
      ],
    };
    const result = await Effect.runPromise(Schema.decodeUnknown(GeminiWriteResponseSchema)(raw));
    expect(result.sections[0].stories[0].highlights).toHaveLength(1);
    expect(result.sections[0].stories[0].highlights?.[0].url).toBe("https://youtube.com/watch?v=1");
  });
});

describe("GeminiWriteResponseSchema with topSources", () => {
```

### Verify

```bash
pnpm --filter @pokedojo/ingest test -- types
pnpm --filter @pokedojo/ingest typecheck
```

### Commit

```bash
git commit -m "feat(ingest): add highlights field to write pass types"
```

---

## Task 3: Updating Pass 3a prompt to name highlights

Pass 3a currently instructs the writer to "leave topSources empty". Rewrite to ask for 0-3 highlights with soft guidance, and update the response schema block in the prompt.

### Edit 3.1: Rewrite the source-ranking rules and JSON schema in `SYSTEM_PROMPT`

**File:** `apps/ingest/src/summarize/write.ts`

old_str:
```
Source ranking rules:
- Do NOT pick sources in this pass. Leave topSources empty or omit it.
- Source selection happens in a dedicated follow-up pass with full newsletter context.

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
          "imageUrl": "optional-best-image-url"
        }
      ]
    }
  ]
}

Each story MUST include the clusterId from the input data so sources can be matched correctly.

Group stories by section. Order sections by importance (tournament results first, community last).`;
```
new_str:
```
Highlight rules — YOUR job in this pass:
- For each story, you MAY name up to 3 URLs as "highlights" — the links a reader should click if they only click one.
- Prefer 1-2 highlights when the story has a clear anchor (one video or article that IS the story — e.g., a single tournament recap, a single card reveal).
- Use 0 highlights for aggregate stories where many sources contribute roughly equally (e.g., a broad meta shift synthesized from multiple takes).
- Never more than 3 highlights per story. Never invent URLs — copy exactly from the input storyItems.
- Include a short "reason" per highlight explaining why it's the anchor (not shown to readers; used for debugging).
- Do NOT fill in the remaining supporting sources — a follow-up pass handles that with global platform-diversity constraints.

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
```

### Edit 3.2: Update `buildPrompt` closing instruction

**File:** `apps/ingest/src/summarize/write.ts`

old_str:
```
Always include the "clusterId" field from each story's input data in your output. Do NOT include topSources — source selection is handled separately.${historyBlock}

Remember: group by section, pick the best image from each story's items (prefer PokéBeach/Pokemon.com images over YouTube thumbnails).`;
```
new_str:
```
Always include the "clusterId" field from each story's input data in your output. For each story, decide whether it has a clear anchor (1-2 highlights) or is an aggregate (0 highlights). Never more than 3.${historyBlock}

Remember: group by section, pick the best image from each story's items (prefer PokéBeach/Pokemon.com images over YouTube thumbnails).`;
```

### Verify

```bash
pnpm --filter @pokedojo/ingest test -- write
```

### Commit

```bash
git commit -m "feat(ingest): update Pass 3a prompt to name story highlights"
```

---

## Task 4: Passing Pass 3a highlights into Pass 3b as pinned URLs

Pass 3b (`buildSourceSelectPrompt`, `SOURCE_SELECT_SYSTEM`) needs to know which URLs the writer already pinned as highlights, so it fills the remaining slots without dropping or reordering them.

### Edit 4.1: Add `pinnedHighlights` map parameter to `buildSourceSelectPrompt`

**File:** `apps/ingest/src/summarize/write.ts`

old_str:
```
function buildSourceSelectPrompt(
  sections: readonly { category: string; stories: readonly { clusterId?: string; headline: string }[] }[],
  clusterItemsMap: ReadonlyMap<string, readonly { source: string; sourceLabel: string; title: string; url: string }[]>,
): string {
  const storiesWithItems = sections.flatMap((section) =>
    section.stories.map((story) => ({
      availableItems: clusterItemsMap.get(story.clusterId ?? "") ?? [],
      category: section.category,
      clusterId: story.clusterId ?? "unknown",
      headline: story.headline,
    })),
  );

  return `Here is the full newsletter with available source items per story. Pick up to 5 links for each, maximizing BOTH platform diversity and creator diversity across the entire newsletter.

IMPORTANT: For each story, I've listed the platform breakdown. If multiple platforms are available, you MUST pick from different platforms.

${JSON.stringify(storiesWithItems.map((s) => {
    const platformCounts: Record<string, number> = {};
    for (const item of s.availableItems) {
      platformCounts[item.source] = (platformCounts[item.source] ?? 0) + 1;
    }
    return { ...s, platformSummary: platformCounts };
  }), null, 2)}

Remember: track your picks globally. If you've already linked 3 YouTube videos, prefer Reddit/PokéBeach/Limitless for the next story where those are available.`;
}
```
new_str:
```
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
```

### Edit 4.2: Add pinned-highlights section to `SOURCE_SELECT_SYSTEM`

**File:** `apps/ingest/src/summarize/write.ts`

old_str:
```
HARD RULES (violations = failure):
1. PER-STORY PLATFORM MIX IS MANDATORY: If a story's available items include multiple platforms (YouTube, Reddit, Limitless, PokéBeach, TCGPlayer, PokemonCard.io, etc.), you MUST pick from different platforms. Three YouTube links for the same story is NEVER acceptable when other platforms are available.
2. Pick the best 5 sources per story (or fewer only if the cluster has < 5 items with valid URLs)
3. GLOBAL CREATOR DIVERSITY: Don't feature the same creator more than twice in the entire newsletter.
4. GLOBAL PLATFORM BALANCE: Count your picks. If YouTube exceeds 40% of total picks, you MUST pick non-YouTube for remaining stories where alternatives exist.
5. URLs must EXACTLY match the provided item URLs (copy-paste, don't modify)
6. NEVER pick items with empty URLs
7. UNDERREPRESENTED SOURCE BOOST: Slightly prefer links from TCGPlayer, PokemonCard.io, pokemon.com, and Limitless when they are available and relevant. These sources are often overlooked in favor of YouTube/Reddit but provide high-quality written analysis.
```
new_str:
```
HARD RULES (violations = failure):
1. PINNED HIGHLIGHTS COME FIRST: Every URL in the story's "pinnedHighlightUrls" MUST appear in your picks for that story, in the same order, before any supporting sources. Never drop, reorder, or replace a pinned highlight — the editor already chose them.
2. PER-STORY PLATFORM MIX IS MANDATORY (for supporting picks): After the pinned highlights, if a story's remaining available items include multiple platforms, you MUST pick supporting sources from different platforms. Three YouTube links for the same story is NEVER acceptable when other platforms are available.
3. Pick up to 5 sources per story (pinned + supporting combined). Fewer only if the cluster has < 5 items with valid URLs.
4. GLOBAL CREATOR DIVERSITY: Don't feature the same creator more than twice in the entire newsletter. Pinned highlights count toward this total.
5. GLOBAL PLATFORM BALANCE: Count all your picks (pinned + supporting). If YouTube exceeds 40% of total picks, you MUST pick non-YouTube supporting sources for remaining stories where alternatives exist.
6. URLs must EXACTLY match the provided item URLs (copy-paste, don't modify)
7. NEVER pick items with empty URLs
8. UNDERREPRESENTED SOURCE BOOST: For supporting picks, slightly prefer links from TCGPlayer, PokemonCard.io, pokemon.com, and Limitless when they are available and relevant. These sources are often overlooked in favor of YouTube/Reddit but provide high-quality written analysis.
```

### Edit 4.3: Thread `pinnedHighlights` through `writeEdition`

**File:** `apps/ingest/src/summarize/write.ts`

old_str:
```
    const sourcePrompt = buildSourceSelectPrompt(geminiResponse.sections, clusterItemsMap);
```
new_str:
```
    const pinnedHighlights = new Map<string, readonly string[]>();
    for (const section of geminiResponse.sections) {
      for (const story of section.stories) {
        if (!story.clusterId) continue;
        const urls = (story.highlights ?? []).slice(0, 3).map((h) => h.url);
        if (urls.length > 0) pinnedHighlights.set(story.clusterId, urls);
      }
    }

    const sourcePrompt = buildSourceSelectPrompt(geminiResponse.sections, clusterItemsMap, pinnedHighlights);
```

### Verify

```bash
pnpm --filter @pokedojo/ingest typecheck
```

### Commit

```bash
git commit -m "feat(ingest): pass Pass 3a highlights as pinned URLs to Pass 3b"
```

---

## Task 5: Ordering highlights first in `selectTopSources` + attaching highlights to final story

Two things happen here:
1. Deterministically enforce "pinned URLs come first" in `selectTopSources` so we don't rely solely on the LLM.
2. When building the final `sections` output, attach the `highlights` array (with reason) onto each story.

### Edit 5.1: Add `pinnedUrls` parameter to `selectTopSources`

**File:** `apps/ingest/src/summarize/write.ts`

old_str:
```
/**
 * Pick up to MAX_SOURCES items, enforcing platform diversity:
 * 1. Best item from each unique platform (one per platform)
 * 2. Fill remaining slots with next-best from any platform
 *
 * Uses LLM picks as the priority ordering when available,
 * falls back to cluster item order.
 */
export function selectTopSources(
  llmRanked: readonly GeminiRankedSource[] | undefined,
  clusterItems: readonly NewsletterItem[],
): { label: string; title: string; url: string }[] {
  // Only consider items with actual URLs
  const validItems = clusterItems.filter((item) => item.url.length > 0);

  // Build priority-ordered candidate list: LLM picks first, then remaining cluster items
  const itemsByUrl = new Map(
    validItems.map((item) => [item.url.toLowerCase(), item]),
  );
  const candidates: NewsletterItem[] = [];
  const usedUrls = new Set<string>();

  // LLM picks get priority ordering
  if (llmRanked && llmRanked.length > 0) {
    for (const ranked of llmRanked) {
      if (!ranked.url) continue;
      const item = itemsByUrl.get(ranked.url.toLowerCase());
      if (item && !usedUrls.has(item.url.toLowerCase())) {
        candidates.push(item);
        usedUrls.add(item.url.toLowerCase());
      }
    }
  }

  // Append remaining valid items not already in candidates
  for (const item of validItems) {
    if (!usedUrls.has(item.url.toLowerCase())) {
      candidates.push(item);
      usedUrls.add(item.url.toLowerCase());
    }
  }

  // --- Platform-diverse selection ---
  // Pass 1: Pick the best (first) item from each unique platform
  const result: { label: string; title: string; url: string }[] = [];
  const pickedPlatforms = new Set<string>();
  const pickedUrls = new Set<string>();

  for (const item of candidates) {
    if (result.length >= MAX_SOURCES) break;
    if (pickedPlatforms.has(item.source)) continue;
    pickedPlatforms.add(item.source);
    pickedUrls.add(item.url.toLowerCase());
    result.push({
      label: item.sourceLabel ?? SOURCE_LABELS[item.source] ?? item.source,
      title: item.title,
      url: item.url,
    });
  }

  // Pass 2: Fill remaining slots from any platform (allow duplicates)
  if (result.length < MAX_SOURCES) {
    for (const item of candidates) {
      if (result.length >= MAX_SOURCES) break;
      if (pickedUrls.has(item.url.toLowerCase())) continue;
      pickedUrls.add(item.url.toLowerCase());
      result.push({
        label: item.sourceLabel ?? SOURCE_LABELS[item.source] ?? item.source,
        title: item.title,
        url: item.url,
      });
    }
  }

  return result;
}
```
new_str:
```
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
```

### Edit 5.2: Pass `pinnedUrls` and attach `highlights` in the merge step

**File:** `apps/ingest/src/summarize/write.ts`

old_str:
```
    // --- Merge: attach sources to stories ---
    const sections = geminiResponse.sections.map((section) => {
      const stories = section.stories.map((story) => {
        const clusterRealItems: NewsletterItem[] = story.clusterId
          ? (clusterMap.get(story.clusterId)?.itemIndices.map((idx) => items[idx]).filter(Boolean) ?? [])
          : [];
        const picked = story.clusterId
          ? pickedByCluster.get(story.clusterId)
          : undefined;

        const sources = selectTopSources(
          picked?.map((p) => ({ reason: p.reason, url: p.url })),
          clusterRealItems,
        );

        return {
          blurb: story.blurb,
          headline: story.headline,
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
```
new_str:
```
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
```

### Test: extend `write.test.ts` with pinned-URL behavior

**File:** `apps/ingest/src/summarize/write.test.ts`

old_str:
```
  it("should allow duplicate platforms when no alternatives exist", () => {
```
new_str:
```
  it("should place pinned URLs first, in the order given", () => {
    const mixedCluster: NewsletterItem[] = [
      makeItem({ source: "youtube", sourceLabel: "YouTube", title: "Video A", url: "https://youtube.com/watch?v=aaa" }),
      makeItem({ source: "reddit", sourceLabel: "r/pkmntcg", title: "Discussion", url: "https://reddit.com/r/pkmntcg/xyz" }),
      makeItem({ source: "pokebeach", sourceLabel: "PokéBeach", title: "Article", url: "https://pokebeach.com/x" }),
      makeItem({ source: "limitless", sourceLabel: "Limitless", title: "Standings", url: "https://limitlesstcg.com/x" }),
    ];

    // Pin the reddit URL — it should come first even though youtube is first in the cluster
    const result = selectTopSources(undefined, mixedCluster, ["https://reddit.com/r/pkmntcg/xyz"]);

    expect(result[0].url).toBe("https://reddit.com/r/pkmntcg/xyz");
    expect(result).toHaveLength(4);
  });

  it("should preserve pinned URL ordering across multiple highlights", () => {
    const mixedCluster: NewsletterItem[] = [
      makeItem({ source: "youtube", title: "A", url: "https://youtube.com/a" }),
      makeItem({ source: "reddit", title: "B", url: "https://reddit.com/b" }),
      makeItem({ source: "pokebeach", title: "C", url: "https://pokebeach.com/c" }),
    ];

    const result = selectTopSources(
      undefined,
      mixedCluster,
      ["https://pokebeach.com/c", "https://reddit.com/b"],
    );

    expect(result[0].url).toBe("https://pokebeach.com/c");
    expect(result[1].url).toBe("https://reddit.com/b");
  });

  it("should silently drop pinned URLs that don't match cluster items", () => {
    const mixedCluster: NewsletterItem[] = [
      makeItem({ source: "youtube", title: "A", url: "https://youtube.com/a" }),
      makeItem({ source: "reddit", title: "B", url: "https://reddit.com/b" }),
    ];

    const result = selectTopSources(undefined, mixedCluster, ["https://example.com/ghost"]);

    expect(result).toHaveLength(2);
    expect(result[0].url).toBe("https://youtube.com/a");
  });

  it("should allow duplicate platforms when no alternatives exist", () => {
```

### Verify

```bash
pnpm --filter @pokedojo/ingest test -- write
pnpm --filter @pokedojo/ingest typecheck
```

### Commit

```bash
git commit -m "feat(ingest): pin highlights first in selectTopSources and attach to story"
```

---

## Task 6: Adding a verb-picker helper (Watch / Read / Discuss)

Shared pure function for both web and email renderers. Colocated with the read schema in `packages/db` since both consumers already import from there.

### Edit 6.1: Create the verb helper

**File (new):** `packages/db/src/newsletter-verb.ts`

```ts
/**
 * Maps a source label (e.g., "YouTube", "r/pkmntcg", "PokéBeach") to
 * a call-to-action verb used in highlight rendering.
 */

const DISCUSS_LABELS = new Set(["r/pkmntcg", "Twitter", "Reddit"]);
const WATCH_LABELS = new Set(["YouTube"]);

export type HighlightVerb = "Discuss" | "Read" | "Watch";

export function highlightVerb(label: string): HighlightVerb {
  if (WATCH_LABELS.has(label)) return "Watch";
  if (DISCUSS_LABELS.has(label)) return "Discuss";
  // Heuristics for label variants
  if (/youtube/i.test(label)) return "Watch";
  if (/reddit|twitter|discord/i.test(label)) return "Discuss";
  return "Read";
}
```

### Edit 6.2: Export from `packages/db` index

**File:** `packages/db/src/index.ts`

old_str:
```
export type { NewsletterEditionDoc } from './newsletter-schema.js';
export { decodeEditionDoc, NewsletterEditionDocSchema } from './newsletter-schema.js';
```
new_str:
```
export type { NewsletterEditionDoc } from './newsletter-schema.js';
export { decodeEditionDoc, NewsletterEditionDocSchema } from './newsletter-schema.js';
export type { HighlightVerb } from './newsletter-verb.js';
export { highlightVerb } from './newsletter-verb.js';
```

### Test

**File (new):** `packages/db/src/newsletter-verb.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { highlightVerb } from "./newsletter-verb.js";

describe("highlightVerb", () => {
  it("returns Watch for YouTube", () => {
    expect(highlightVerb("YouTube")).toBe("Watch");
    expect(highlightVerb("TrickyGym (YouTube)")).toBe("Watch");
  });

  it("returns Discuss for reddit/twitter labels", () => {
    expect(highlightVerb("r/pkmntcg")).toBe("Discuss");
    expect(highlightVerb("Reddit")).toBe("Discuss");
    expect(highlightVerb("Twitter")).toBe("Discuss");
  });

  it("returns Read for everything else", () => {
    expect(highlightVerb("PokéBeach")).toBe("Read");
    expect(highlightVerb("Pokémon.com")).toBe("Read");
    expect(highlightVerb("Limitless TCG")).toBe("Read");
    expect(highlightVerb("TCGPlayer")).toBe("Read");
    expect(highlightVerb("PokémonCard.io")).toBe("Read");
    expect(highlightVerb("Unknown source")).toBe("Read");
  });
});
```

### Verify

```bash
pnpm --filter @pokedojo/db test -- newsletter-verb
```

### Commit

```bash
git commit -m "feat(db): add highlightVerb helper for newsletter renderers"
```

---

## Task 7: Rendering highlights on the web newsletter route

Split `story.sources` into highlights and supporting using `story.highlights`. Highlights render bold with verb prefix. Supporting renders under a muted "More coverage" heading. When `highlights` is absent or empty, render the current flat list (backward compatible).

### Edit 7.1: Import `highlightVerb`

**File:** `apps/web/app/routes/newsletter.$editionId.tsx`

old_str:
```
import {
  NewsletterQueries,
  NewsletterQueriesLive,
} from '@pokedojo/db';
```
new_str:
```
import {
  highlightVerb,
  NewsletterQueries,
  NewsletterQueriesLive,
} from '@pokedojo/db';
```

### Edit 7.2: Replace the story-card source block

**File:** `apps/web/app/routes/newsletter.$editionId.tsx`

old_str:
```
              {section.stories.map((story, i) => (
                <div
                  className="rounded-lg border border-border/50 bg-surface-100 p-5"
                  key={`${section.category}-${String(i)}`}
                >
                  <h3 className="font-semibold text-content-primary mb-2">
                    {story.headline}
                  </h3>
                  <p className="text-content-secondary text-sm mb-3">
                    {story.blurb}
                  </p>
                  {story.sources.length > 0 && (
                    <div className="flex flex-col gap-1.5 mt-2">
                      {story.sources.map((src) => (
                        <a
                          className="text-sm text-brand hover:underline"
                          href={src.url}
                          key={src.url}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          {src.title} — {src.label} ↗
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
```
new_str:
```
              {section.stories.map((story, i) => {
                const highlightUrlSet = new Set(
                  (story.highlights ?? []).map((h) => h.url.toLowerCase()),
                );
                const highlightSources = story.sources.filter((s) =>
                  highlightUrlSet.has(s.url.toLowerCase()),
                );
                const supportingSources = story.sources.filter(
                  (s) => !highlightUrlSet.has(s.url.toLowerCase()),
                );

                return (
                  <div
                    className="rounded-lg border border-border/50 bg-surface-100 p-5"
                    key={`${section.category}-${String(i)}`}
                  >
                    <h3 className="font-semibold text-content-primary mb-2">
                      {story.headline}
                    </h3>
                    <p className="text-content-secondary text-sm mb-3">
                      {story.blurb}
                    </p>

                    {highlightSources.length > 0 && (
                      <div className="flex flex-col gap-2 mt-3">
                        {highlightSources.map((src) => (
                          <a
                            className="text-sm text-brand font-medium hover:underline"
                            href={src.url}
                            key={src.url}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            <span className="text-content-muted mr-1.5">
                              {highlightVerb(src.label)} →
                            </span>
                            {src.title ?? src.label}
                            <span className="text-content-muted ml-1.5">
                              · {src.label} ↗
                            </span>
                          </a>
                        ))}
                      </div>
                    )}

                    {supportingSources.length > 0 && (
                      <div className="mt-3">
                        {highlightSources.length > 0 && (
                          <p className="text-xs uppercase tracking-wide text-content-muted mb-1.5">
                            More coverage
                          </p>
                        )}
                        <div className="flex flex-col gap-1">
                          {supportingSources.map((src) => (
                            <a
                              className="text-sm text-content-tertiary hover:text-brand hover:underline"
                              href={src.url}
                              key={src.url}
                              rel="noopener noreferrer"
                              target="_blank"
                            >
                              {src.title ?? src.label} — {src.label} ↗
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
```

### Verify

```bash
pnpm --filter @pokedojo/web typecheck
pnpm --filter @pokedojo/web lint
# Manual visual: pnpm dev, then open http://localhost:3000/newsletter/2026-07-09
```

### Commit

```bash
git commit -m "feat(web): render newsletter highlights with verb prefix and supporting tier"
```

---

## Task 8: Rendering highlights + titles in the email template

Add titles to every source link (currently missing). Highlights render as full-title bold links with verb prefix, one per line. Supporting renders as an inline pill row.

### Edit 8.1: Import `highlightVerb`

**File:** `packages/email/src/templates/newsletter-edition.tsx`

old_str:
```
import type { NewsletterEditionDoc } from "@pokedojo/db";

import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import * as React from "react";
```
new_str:
```
import type { NewsletterEditionDoc } from "@pokedojo/db";

import { highlightVerb } from "@pokedojo/db";
import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import * as React from "react";
```

### Edit 8.2: Replace the sources block with highlight + supporting rendering

**File:** `packages/email/src/templates/newsletter-edition.tsx`

old_str:
```
              {section.stories.map((story, i) => (
                <Section key={`${section.category}-${String(i)}`} style={storyStyle}>
                  <Heading as="h3" style={storyHeadlineStyle}>
                    {story.headline}
                  </Heading>
                  <Text style={storyBlurbStyle}>{story.blurb}</Text>
                  {story.sources.length > 0 && (
                    <Text style={sourcesStyle}>
                      {story.sources.map((src, j) => (
                        <React.Fragment key={src.url}>
                          {j > 0 && " · "}
                          <Link href={src.url} style={sourceLinkStyle}>
                            {src.label} ↗
                          </Link>
                        </React.Fragment>
                      ))}
                    </Text>
                  )}
                </Section>
              ))}
```
new_str:
```
              {section.stories.map((story, i) => {
                const highlightUrlSet = new Set(
                  (story.highlights ?? []).map((h) => h.url.toLowerCase()),
                );
                const highlightSources = story.sources.filter((s) =>
                  highlightUrlSet.has(s.url.toLowerCase()),
                );
                const supportingSources = story.sources.filter(
                  (s) => !highlightUrlSet.has(s.url.toLowerCase()),
                );

                return (
                  <Section key={`${section.category}-${String(i)}`} style={storyStyle}>
                    <Heading as="h3" style={storyHeadlineStyle}>
                      {story.headline}
                    </Heading>
                    <Text style={storyBlurbStyle}>{story.blurb}</Text>

                    {highlightSources.map((src) => (
                      <Text key={src.url} style={highlightLineStyle}>
                        <span style={highlightVerbStyle}>{highlightVerb(src.label)} → </span>
                        <Link href={src.url} style={highlightLinkStyle}>
                          {src.title ?? src.label}
                        </Link>
                        <span style={highlightMetaStyle}> · {src.label} ↗</span>
                      </Text>
                    ))}

                    {supportingSources.length > 0 && (
                      <Text style={sourcesStyle}>
                        {highlightSources.length > 0 && (
                          <span style={supportingLabelStyle}>More coverage: </span>
                        )}
                        {supportingSources.map((src, j) => (
                          <React.Fragment key={src.url}>
                            {j > 0 && " · "}
                            <Link href={src.url} style={sourceLinkStyle} title={src.title ?? src.label}>
                              {src.label} ↗
                            </Link>
                          </React.Fragment>
                        ))}
                      </Text>
                    )}
                  </Section>
                );
              })}
```

### Edit 8.3: Add the new style objects

**File:** `packages/email/src/templates/newsletter-edition.tsx`

old_str:
```
const sourceLinkStyle: React.CSSProperties = {
  color: "#60a5fa",
  textDecoration: "none",
};
```
new_str:
```
const sourceLinkStyle: React.CSSProperties = {
  color: "#60a5fa",
  textDecoration: "none",
};

const highlightLineStyle: React.CSSProperties = {
  color: "#e2e8f0",
  fontSize: "14px",
  fontWeight: 600,
  lineHeight: "1.5",
  margin: "6px 0 0",
};

const highlightVerbStyle: React.CSSProperties = {
  color: "#fbbf24",
  fontWeight: 700,
};

const highlightLinkStyle: React.CSSProperties = {
  color: "#e2e8f0",
  fontWeight: 600,
  textDecoration: "underline",
};

const highlightMetaStyle: React.CSSProperties = {
  color: "#94a3b8",
  fontSize: "12px",
  fontWeight: 400,
};

const supportingLabelStyle: React.CSSProperties = {
  color: "#64748b",
  fontSize: "11px",
  textTransform: "uppercase",
};
```

### Verify

```bash
pnpm --filter @pokedojo/email typecheck
# If email package has a preview/render command, run it:
pnpm --filter @pokedojo/email build
```

### Commit

```bash
git commit -m "feat(email): render newsletter highlights with titles and verb prefix"
```

---

## Task 9: Regenerating 2026-07-09 as smoke test (operational)

Not a code change. After Tasks 1-8 land, re-run curation for 2026-07-09 under the new pipeline and spot-check both surfaces.

### Steps

```bash
# 1. Curate — this overwrites the existing draft with the new highlight-aware pipeline
pnpm --filter @pokedojo/ingest curate-newsletter --date 2026-07-09

# 2. Visual QA (web)
# Open https://dev.pokedojo.pro/newsletter/2026-07-09 and verify:
#   - At least some stories show "Watch/Read/Discuss →" highlight lines with full titles
#   - Supporting sources render under "More coverage" in a muted tone
#   - Aggregate stories (no highlights) render as a flat list (fallback path)

# 3. Visual QA (email) — use the email package's preview if available, or inspect the
# rendered HTML via a script similar to scripts/send-newsletter.mts but writing to
# /tmp/newsletter-preview.html instead of MailerSend.

# 4. If it looks good, promote 2026-07-09 by updating status from "draft" to "approved":
node --experimental-strip-types scripts/approve-newsletter.mts 2026-07-09
# (or manually update in Firestore console)
```

### Rollback plan

If the new pipeline produces bad highlights on 2026-07-09, re-run against a known-good git ref (main before this branch) — the schema is additive, so old code decoding new documents ignores the `highlights` field.

---

## Order of execution

Tasks 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9. Tasks 6-8 can be parallel with 3-5 in principle, but a linear order avoids merge friction.

## Total scope

- 8 code tasks, 1 operational task.
- ~11 file edits + 3 new files (2 test files, 1 verb helper).
- Approx 2-5 minutes each in Pass 2 form.
- No schema migrations. Fully backward compatible.
