---
title: Weekly newsletter generation after daily source scrapes
status: implemented
date: 2026-12-21
---

# Weekly newsletter generation after daily source scrapes

## Problem

The weekly newsletter Cloud Scheduler job runs Thursday at 06:00 UTC
(`infra/ingest.ts`, `pokedojo-newsletter-weekly`). Daily ingest sources finish
between 08:00 and 13:00 UTC, so items published after the previous day's last
scrape and before 06:00 Thursday are not in BigQuery when the edition runs.
They are also earlier than the next edition's 7-day published-at window start,
so neither edition can include them. The blind spot held 23 to 36 eligible
items per week (11% to 21%) across the four audited windows.

On 2026-12-17 Cloud Scheduler delivered two overlapping POSTs to
`/transform/newsletter`. Both ran the pipeline and wrote the same date-based
edition document. The newsletter sink writes unconditionally with `.set`, so
the second run overwrote the first draft.

## Goals and success signals

- The Thursday edition runs after that day's daily source scrapes complete, so
  items published Wednesday afternoon through Thursday morning are already
  ingested and inside the 7-day published-at window.
- The residual gap is explicit: items published after the last Thursday source
  scrape (13:00 UTC) and before the run (14:00 UTC) remain out of reach until
  the following week, measured at 1 to 4 items per week (about 0.5% to 2.3%).
- Duplicate or overlapping scheduler deliveries to `/transform/newsletter` are
  idempotent per edition id: the first write wins, a later run never
  overwrites an existing edition document, and creator-history appearances do
  not duplicate on replay.
- Existing newsletter publish, send, resolve, archive, and MailerSend
  CLI-only behavior is unchanged.

## Decisions

- **Schedule (Chris, 2026-12-21):** move the weekly newsletter trigger from
  Thursday 06:00 UTC to Thursday 14:00 UTC. Reason: RSS is the last daily
  source at 13:00 UTC, and 14:00 leaves an hour of headroom without colliding
  with another scheduled job. A later Thursday draft is acceptable.
- **Residual gap (Chris, 2026-12-21):** accept the residual 1 to 4 items per
  week (about 0.5% to 2.3%) rather than implement an overlapping lookback and
  cross-edition URL dedupe. Reason: the schedule move removes 90% or more of
  the blind spot for a small, low-risk change; overlap plus dedupe is a larger
  behavior change to the editorial window. Rejected: zero-gap overlapping
  lookback with cross-edition URL dedupe in this ticket.
- **Duplicate-delivery safety (Chris, 2026-12-21):** include idempotency per
  edition id in this ticket. Reason: the 2026-12-17 evidence shows the current
  unconditional `.set` can overwrite a draft; a Firestore transaction that
  creates the edition only when absent is small, atomic, and directly prevents
  the overwrite.
- **Scheduler overlap (Chris, 2026-12-21):** accept the minute overlap with the
  hourly `pokedojo-stale-unit-sweep` job, which also fires at minute 0 on
  Thursday 14:00 UTC. Reason: it is a lightweight sweep on `/sweep` and does
  not block the newsletter draft. Rejected: shifting the newsletter to 14:15
  UTC solely to avoid the overlap.

## Requirements

1. `infra/ingest.ts` schedules `pokedojo-newsletter-weekly` at `0 14 * * 4`
   (Thursday 14:00 UTC) with `Etc/UTC`.
2. `newsletterPipeline.schedule` is `0 14 * * 4`, matching the scheduler in
   `infra/ingest.ts`.
3. A regression test pins the newsletter schedule after every daily source
   schedule declared in `infra/ingest.ts` and pins the weekly window math at a
   Thursday 14:00 UTC run.
4. `newsletterInputQuery` keeps its trailing 7-day published-at lookback;
   items published after Wednesday 13:00 UTC are inside the window when the
   Thursday 14:00 UTC run executes.
5. The newsletter sink writes each edition in a Firestore transaction that
   reads the edition document first and writes the edition plus its creator
   appearance rows only when the edition document does not exist.
6. When an edition document already exists, the sink leaves it untouched,
   writes no edition or appearance fields, and does not count it as written;
   the pipeline run still completes successfully.
7. A batch containing existing and new editions writes only the new ones.
8. Transaction and write failures are mapped to `SinkWriteError` with the
   newsletter collection and edition id context.
9. `CreatorHistory.recordAppearances` writes deterministic document ids keyed
   by edition id and URI-encoded creator id with create-if-absent semantics,
   so replaying the same edition keeps the first appearance rows; creator ids
   with slashes remain valid document ids. `CreatorHistoryLive` and the test
   factory share one service implementation.
10. Duplicate appearance-write failures other than Firestore ALREADY_EXISTS
    surface as `CreatorHistoryError`; ALREADY_EXISTS is treated as an
    idempotent skip.
11. The accepted residual gap (1 to 4 items per week, about 0.5% to 2.3%) is
    recorded in this spec's Decisions section.
12. Newsletter publish, send, resolve, and MailerSend CLI-only behavior are
    unchanged.

## Module interfaces and types

No new service tags or schemas are introduced. The existing sink contract is
unchanged, and duplicate skipping is internal to `createNewsletterSink`.

```ts
// apps/ingest/src/transform/newsletter/pipeline.ts
export const NEWSLETTER_SCHEDULE = "0 14 * * 4";
export const newsletterPipeline: Pipeline; // schedule: NEWSLETTER_SCHEDULE
export function newsletterInputQuery(
  params: PipelineParams,
  now?: Date,
): PipelineInputQuery;

// apps/ingest/src/transform/newsletter/sink.ts
export function createNewsletterSink(
  db: FirebaseFirestore.Firestore,
): PipelineSink; // write is create-if-absent per edition id

// apps/ingest/src/editions/creator-history.ts
export function countCreatorAppearances(
  edition: Pick<EditionDocument, "sections">,
): readonly CreatorAppearanceInput[];

export function creatorAppearanceDocId(
  editionId: string,
  creatorId: string,
): string;

export interface CreatorHistoryService {
  readonly recordAppearances: (
    editionId: string,
    creators: readonly CreatorAppearanceInput[],
  ) => Effect.Effect<void, CreatorHistoryError>; // deterministic create-if-absent per edition+creator
}
```

## Non-goals

- Overlapping lookback across editions and cross-edition URL dedupe.
- Claiming or locking the pipeline before the LLM passes run; duplicate runs
  may still do compute, but cannot overwrite an edition document.
- Making the manual `curate-newsletter` path's `saveEdition` create-if-absent;
  re-curating an existing date can still overwrite its edition while its
  creator appearance rows stay first-write-wins.
- Changing newsletter prompts, content selection, publishing, sending, or
  archive behavior.
- Changing other Cloud Scheduler jobs.
- Editing production editions or sending email.

## Verification

- `pnpm lint && pnpm typecheck && pnpm test`.
- Targeted ingest tests for the newsletter schedule/window regression, sink
  idempotency (duplicate write leaves the first edition untouched), and
  creator-history replay idempotency.
- `pulumi preview` equivalent for the `infra/ingest.ts` schedule change when
  Pulumi credentials are available; otherwise report the exact diff and
  unchanged resource shape.
