# Reddit Ingest & Newsletter Automation

> Schedule updated: weekly newsletter generation now runs Thursday 14:00 UTC
> after daily source scrapes. See
> [2026-12-21-newsletter-after-source-scrapes.md](2026-12-21-newsletter-after-source-scrapes.md).

**Date:** 2026-09-04
**Status:** Draft
**Depends on:** Proven Cloud Run reddit run (`reddit-posts-1788578589293`, 25/25 rows in BQ, 0 errors)

## Problem

The weekly newsletter flow has two manual steps that should be automated:

1. **Reddit ingest is manual.** The `reddit-posts` scheduler
   (`pokedojo-reddit-posts-daily`, `0 11 * * *`) is PAUSED because the source
   historically failed in Cloud Run and had to be triggered locally. The
   source now works in Cloud Run — the 2026-09-04 dispatch completed all 25
   work units with zero failures and all 25 rows landed in
   `pokedojo_ingest.raw_items` (source=`reddit`).
2. **Newsletter pipeline is CLI-only.** `pnpm ingest-newsletter` is the only
   way to generate an edition. It is not exposed as a `/transform/*` endpoint
   and has no Cloud Scheduler job, so nobody is scheduled to produce the
   weekly draft.

## Goals

- Unpause the **daily** reddit cron at `0 11 * * *` so the week's top posts
  are ingested continuously (no manual dispatch).
- Expose the newsletter pipeline as `/transform/newsletter` and run it on a
  **weekly** cron (Thursday `14:00` UTC, after daily source scrapes; originally
  `06:00` UTC) that writes a draft edition to Firestore.
- Leave curation manual — editions land as `status: "draft"` in
  `newsletter_editions`, unchanged from today.

## Non-Goals

- No automated publishing of editions (stays `draft` for human curation).
- No changes to the reddit source adapter, scraper, or BQ write path.
- No changes to the newsletter clustering/ranking/writing logic or prompts.
- No daily newsletter.
- No backfill/cleanup of old reddit rows.

## Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Reddit cadence | Daily `0 11 * * *` (unpause existing job) | Watermark dedup (`watermarked-source.ts`) skips already-processed post IDs, so daily runs capture the *union* of posts in the r/pkmntcg top-25 across the week — "most popular over the week" |
| Reddit unpause mechanism | Add explicit `paused: false` to the Pulumi job | Live state was flipped outside Pulumi; an explicit field forces the desired state on `pulumi up` |
| Newsletter cadence | Weekly Thursday `14:00` UTC (`0 14 * * 4`) | Moved from `06:00` UTC so daily source scrapes finish first; see [Newsletter After Source Scrapes](2026-12-21-newsletter-after-source-scrapes.md) |
| Newsletter trigger | Cloud Scheduler → `POST /transform/newsletter` | Reuses the existing transform handler + `TransformerRunner` (BQ→passes→sink) |
| First-run semantics | `TransformerRunner` with no watermark = full backfill, `LIMIT 100` | Matches how all other transform pipelines behave on first run; incremental from week 2 |
| Newsletter sink | Existing `createNewsletterSink(db)` → `newsletter_editions/{edition.id}` as `draft` | Unchanged; idempotent per edition ID (date-based) |

## Implementation

### 1. `infra/ingest.ts` — unpause reddit daily cron

In the existing `reddit-posts-daily` job (currently around line 598):

- Add `paused: false` to the `gcp.cloudscheduler.Job` args.
- Update `description` to reflect browser-scraper discovery.

### 2. `apps/ingest/src/handlers/transform.ts` — register newsletter pipeline

Add to the `pipelines` record:

```ts
"newsletter": createNewsletterPipeline(firestoreClient.db),
```

`createNewsletterPipeline` already wires `createWritePass(db)` (creator
history) and `createNewsletterSink(db)` (draft edition write). The scheduled
path (empty body) goes through `TransformerRunner`, which queries BQ since the
watermark, runs cluster→rank→write, and writes the edition via the sink. All
required layers (Gemini, BQ, Firestore) are already provided by the handler.

### 3. `infra/ingest.ts` — add newsletter weekly cron

New job, modeled on `archetype-profiler-weekly`:

- **Name:** `pokedojo-newsletter-weekly`
- **Schedule:** `0 14 * * 4` (Thursday `14:00` UTC), timeZone `Etc/UTC`
- **Target:** `${ingestService.uri}/transform/newsletter`, `POST`, body `{}`
- **OIDC:** `ingestSa.email`
- **Retry:** `retryCount: 3`, backoff `60s`/`300s`, maxDoublings `2`

## Verification

- `pnpm --filter infra typecheck`
- `pnpm --filter ingest test` + `pnpm --filter ingest typecheck`
- Manual smoke: `POST /transform/newsletter` once to confirm a draft edition
  lands in `newsletter_editions` before relying on the cron.
- Confirm scheduler jobs exist after deploy: `gcloud scheduler jobs list`
  (reddit job `ENABLED`, newsletter job present).