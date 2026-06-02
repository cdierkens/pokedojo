# Spec: Newsletter Weighted Ranking with Decay (#104)

**Status:** Draft  
**Date:** 2026-06-02  
**Issue:** https://github.com/cdierkens/pokedojo/issues/104

---

## Problem

The newsletter write pass (`apps/ingest/src/summarize/write.ts`) attaches **all** deduplicated source links to each story via `buildSourcesFromCluster()`. This produces cluttered stories with 5-8 links of varying relevance. Additionally, prolific creators (e.g., TrickyGym) can dominate top-link positions across stories and across weeks.

## Solution

1. **LLM-ranked top-3 sources** — During the write pass, Gemini receives all source URLs per cluster and returns the top 3 ranked by relevance to the cluster topic.
2. **Intra-edition decay** — Prompt constraint preventing the same creator from dominating top-link position across multiple stories in one edition.
3. **Inter-edition decay** — Firestore-backed creator history tracking recent appearances; injected into write prompt to favor less-featured creators.
4. **Re-runnable editions** — CLI `--date` flag to regenerate past editions with new logic.
5. **CTA block** — Fixed promotional section in the email template before footer.

---

## Module 1: Schema Changes (`apps/ingest/src/summarize/types.ts`)

### New schema addition

```typescript
/** Source ranking returned by Gemini in the write pass */
export const GeminiRankedSourceSchema = S.Struct({
  /** Why this source is relevant to the cluster topic */
  reason: S.String,
  /** The URL selected from the provided source list */
  url: S.String,
});

export type GeminiRankedSource = S.Schema.Type<typeof GeminiRankedSourceSchema>;
```

### Modified schema

`GeminiWriteStorySchema` gains a `topSources` field:

```typescript
export const GeminiWriteStorySchema = S.Struct({
  blurb: S.String,
  headline: S.String,
  imageUrl: S.optional(S.NullOr(S.String)),
  /** Top 1-3 source URLs ranked by relevance to the story topic */
  topSources: S.Array(GeminiRankedSourceSchema),
});
```

---

## Module 2: Write Pass Updates (`apps/ingest/src/summarize/write.ts`)

### Signature change

```typescript
export const writeEdition = (
  ranked: RankedStory[],
  clusters: StoryCluster[],
  items: NewsletterItem[],
  options?: { creatorHistory?: CreatorAppearance[] },
): Effect.Effect<
  NewsletterEdition,
  GeminiApiError | GeminiAuthError | GeminiParseError,
  GeminiService
> => { ... }
```

### Prompt changes

1. **Source URLs included per story** — `buildPrompt` sends each cluster's full source list (url + label + title) so Gemini can rank them.
2. **Top-3 instruction** — System prompt includes: "For each story, select the top 3 most relevant source URLs from the provided list. Return them in `topSources` ordered by relevance."
3. **Intra-edition decay** — System prompt includes: "Avoid placing the same creator/channel as the #1 source across more than 2 stories. Prefer source diversity."
4. **Inter-edition decay** — When `creatorHistory` is provided, prompt includes: "These creators appeared frequently in recent editions: [list]. When quality is comparable, prefer less-featured sources."

### Source selection logic

Replace `buildSourcesFromCluster()` with:

```typescript
function selectTopSources(
  geminiPicks: GeminiRankedSource[],
  cluster: StoryCluster,
  items: NewsletterItem[],
): StorySource[] {
  // Match LLM-picked URLs against real items for label/title
  // Fall back to source-count ordering if LLM URLs don't match
  // Cap at 3
}
```

---

## Module 3: Creator History Service (`apps/ingest/src/editions/creator-history.ts`)

### Data model (Firestore)

Collection: `creator_appearances`  
Document ID: auto-generated  

```typescript
export interface CreatorAppearance {
  readonly creatorId: string;    // sourceLabel (e.g., "TrickyGym (YouTube)")
  readonly editionId: string;    // edition date (e.g., "2026-05-28")
  readonly featuredAt: string;   // ISO timestamp
  readonly storyCount: number;   // times featured in that edition
}
```

### Service interface

```typescript
export interface CreatorHistory {
  readonly getRecentAppearances: (
    lookbackWeeks: number,
  ) => Effect.Effect<readonly CreatorAppearance[], EditionReadError>;
  readonly recordAppearances: (
    editionId: string,
    creators: readonly { creatorId: string; storyCount: number }[],
  ) => Effect.Effect<void, EditionWriteError>;
}

export const CreatorHistory = Context.GenericTag<CreatorHistory>(
  "@pokedojo/CreatorHistory",
);
```

### Error types

Reuses existing `EditionReadError` and `EditionWriteError` from `apps/ingest/src/editions/errors.ts`.

---

## Module 4: Curation Integration (`apps/ingest/src/curate-newsletter.ts`)

### Changes

1. **CLI `--date` flag** — Parse `process.argv` for `--date YYYY-MM-DD`. When provided, compute `since` as (date - 7 days) and `until` as (date + 1 day) for the BigQuery query.
2. **Inject creator history** — Before calling `summarize()`, query `CreatorHistory.getRecentAppearances(4)`.
3. **Pass to write** — Thread `creatorHistory` through `summarize()` → `writeEdition()`.
4. **Record appearances** — After `store.saveEdition()`, extract creators from the edition's sources and call `CreatorHistory.recordAppearances()`.

### Summarize pipeline signature change

```typescript
export const summarize = (
  items: NewsletterItem[],
  options?: { creatorHistory?: CreatorAppearance[] },
): Effect.Effect<NewsletterEdition, SummarizeError, never> => { ... }
```

---

## Module 5: Email CTA (`packages/email/src/templates/newsletter-edition.tsx`)

### New section (before footer)

```tsx
{/* CTA */}
<Section style={ctaSectionStyle}>
  <Text style={ctaTextStyle}>
    🥋 Want to level up your game?
  </Text>
  <Text style={ctaBodyStyle}>
    PokeDojo's interactive training scenarios teach you to read the board
    and make winning plays. Join the waitlist for early access.
  </Text>
  <Link href="https://pokemon.dierkens.dev" style={ctaLinkStyle}>
    Learn more →
  </Link>
</Section>
```

---

## Error Types Summary

| Error | Tag | Module |
|-------|-----|--------|
| `GeminiApiError` | existing | summarize/gemini.ts |
| `GeminiAuthError` | existing | summarize/gemini.ts |
| `GeminiParseError` | existing | summarize/gemini.ts |
| `EditionReadError` | existing | editions/errors.ts |
| `EditionWriteError` | existing | editions/errors.ts |

No new error types required.

---

## Backward Compatibility

- `writeEdition` gains an optional `options` parameter — existing callers continue to work.
- `summarize` gains an optional `options` parameter — same.
- The `GeminiWriteResponseSchema` changes from `stories: [{ headline, blurb, imageUrl }]` to `stories: [{ headline, blurb, imageUrl, topSources }]`. Since this is LLM output and we control the prompt, this is safe.
- Existing Firestore editions retain their current shape — the `sources` field in `EditionDocument` is unaffected (populated after LLM response).

---

## Out of Scope

- Embedding-based similarity scoring (considered, rejected in favor of LLM ranking)
- Per-item engagement metrics threading (score/views from BigQuery → summarize)
- Mid-content CTA placement
- Unsubscribe link (handled by MailerSend at send time)
