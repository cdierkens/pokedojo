---
title: Newsletter publishing workflow and chronological archive
status: shipped
date: 2026-12-20
---

# Newsletter publishing workflow and chronological archive

## Source

- Spec: `docs/specs/2026-12-20-newsletter-publishing-and-archive.md`
- Brief: None. This spec came directly from a 2026-12-20 brainstorm and does not have a separate brief.
- Challenge: `docs/reports/challenge-artifact-plan-2026-12-20-newsletter-publishing-and-archive-round-2.report.json` (pass, round 2)

## Approach and decisions

Build the newsletter lifecycle into the existing `pnpm ops` Effect CLI, separate web publication from email delivery with `publishedAt`, and refresh `/newsletter` as a published-only chronological journal.

- Add optional validated ISO `publishedAt` to `newsletter_editions`. `status` remains the email lifecycle (`draft`, `approved`, `sending`, `sent`).
- Share one publication visibility helper and use it on `/newsletter`, `/newsletter/:editionId`, and `/sitemap.xml`. Production readers see only editions with `publishedAt`; dev preview shows unpublished editions with an indicator.
- Add `pnpm ops newsletter list`, `publish`, `backfill-published`, `send`, and `resolve` on the existing `scripts/cli.ts` command tree.
- Publish sets `publishedAt` and moves a draft to `approved`. Send is separate, dry-run by default, and requires `--confirm`.
- Send preflight validates edition existence, publication, status, render, and non-zero recipients before any status write. After the `sending` write, only definitive non-retryable 4xx provider rejections (excluding 408 and 425) reset to `approved`; network, timeout, 408, 425, 429, 5xx, malformed response, or partial successes stay `sending` with counts reported.
- Add guarded `resolve <id> --status approved|sent --confirm` for editions stuck in `sending`.
- Keep `scripts/send-newsletter.mts` as a thin compatibility wrapper delegating to the ops send path so its documented `--dry-run` usage in the homepage spec keeps working.
- Refresh `/newsletter` into month/year groups with a featured latest issue, hide internal status badges publicly, and add previous/next links on issue pages.

## Rejected alternatives

- Reusing `status` for both web and email visibility: keeps the current publication leak and makes staging impossible.
- Web admin UI first: requires new admin auth and crossing the MailerSend web secret/dependency boundary; ops CLI already exists.
- Automatic rollback on every send error: unsafe because MailerSend retries 429/5xx internally and a failed call may already have been accepted.
- Resumable per-batch send checkpoints now: useful but expands beyond the agreed safe-minimal send pass.
- Deleting `scripts/send-newsletter.mts` outright: conflicts with active `docs/specs/2026-12-19-public-homepage-refresh.md` and `docs/INDEX.md`, which still reference its `--dry-run` path.
- Topic index or search now: needs taxonomy and query work before the archive structure itself is sound.

## Repo facts

- `scripts/cli.ts` builds the root `Command` with Effect CLI and registers subcommands in `withSubcommands`; commands live under `scripts/commands/` (for example `scripts/commands/status.ts`). Root `package.json` exposes `ops` as `tsx scripts/cli.ts`. `scripts/package.json` has no `test` script today, so testable newsletter command modules need a test setup or tests in an existing tested package.
- Newsletter docs live in Firestore `newsletter_editions` with `status` literal `draft | approved | sending | sent` in `packages/db/src/newsletter-schema.ts`; `generatedAt` is required, while `createdAt`, `sentAt`, `itemCount`, and `runId` are optional. The plan adds optional `publishedAt`.
- `packages/db/src/queries/newsletter-firestore.ts` orders `listEditions` by `generatedAt` desc, limit 50. `updateEditionStatus` only updates `status` and optional `sentAt`. `getEdition` decodes with `decodeFirestoreDocOrFail`; list reads drop malformed docs with a warning (`packages/db/src/decode.ts`).
- Existing db tests in `packages/db/src/queries/newsletter.test.ts` cover list/drop behavior and typed `FirestoreDecodeError`; schema tests cover optional fields in `packages/db/src/newsletter-schema.test.ts`.
- `apps/web/app/routes/newsletter._index.tsx` and `newsletter.$editionId.tsx` filter only `draft` in production and display draft/sent/sending badges. `apps/web/app/routes/sitemap[.]xml.ts:66-89` adds every `listEditions()` result to the sitemap.
- Existing web route tests mock layers with `vi.mock` and `createRoutesStub`/`RouterContextProvider` (see `apps/web/app/features/newsletter/unsubscribe-route.test.tsx`). No tests currently cover `/newsletter` list, detail, or sitemap loader newsletter entries.
- `scripts/send-newsletter.mts` requires `MAILERSEND_API_KEY`, `MAILERSEND_FROM_EMAIL`, and `NEWSLETTER_UNSUBSCRIBE_SECRET`; refuses already `sent` or non-`approved` (unless dry-run); aborts on zero subscribers; dry-run renders one message and lists recipients; then marks `sending`, sends batches of 500 via `buildNewsletterBulkMessages`/`sendBulk`, and marks `sent` with `sentAt`. It has no failure rollback.
- `packages/email/src/mailersend-live.ts` retries `429` (`MailerSendRateLimitError`) and `>=500` (`MailerSendApiError` with `statusCode`) up to 3 attempts inside `sendBulk`; network failures become `MailerSendApiError` without `statusCode`; other 4xx carry `statusCode`. `packages/email/src/newsletter-batch.ts` exposes `buildNewsletterBulkMessages` and `newsletterSubject`.
- `apps/ingest/src/scripts/approve-newsletter.ts` has no code callers. `scripts/send-newsletter.mts` is referenced by `docs/INDEX.md:221` and active `docs/specs/2026-12-19-public-homepage-refresh.md`.
- `packages/db/src/firestore.ts` `listWaitlistEmails` filters `isWaitlisted == true`; #526 reactivation writes `unsubscribedAt: null`. No subscriber source change is needed.
- `infra/ingest.ts` weekly newsletter scheduler writes drafts through `/transform/newsletter`; this plan does not change generation.
- User decisions from the spec: separate publish and send; ops CLI first; chronological journal; safe minimal send; publish also approves; guarded resolve command; backfill existing non-draft docs.

## Slices

### Slice 1: Publish editions and show only published editions publicly

- **Value:** An operator can list, backfill, and publish editions through `pnpm ops newsletter`, and production web routes plus sitemap show only editions with `publishedAt`.
- **Scope:** Add validated optional `publishedAt` to the edition schema and db query methods for publishing and backfill. Add shared publication visibility helper. Add ops `newsletter list`, `newsletter publish <id>`, and `newsletter backfill-published` (`--apply` to write). Update public archive/detail/sitemap visibility; map detail `FirestoreDecodeError` to 404; keep production hiding unpublished draft and approved editions while dev preview renders them with an indicator. Excludes send/resolve commands and chronological grouping.
- **Touches:** `packages/db/src/newsletter-schema.ts`, `packages/db/src/queries/newsletter.ts`, `packages/db/src/queries/newsletter-firestore.ts`, `packages/db/src/index.ts`, `packages/logic/src/newsletter/` (visibility helper plus tests), `scripts/cli.ts`, new `scripts/commands/newsletter.ts`, `scripts/package.json` test/dependency setup if command tests live there, `apps/web/app/routes/newsletter._index.tsx`, `apps/web/app/routes/newsletter.$editionId.tsx`, `apps/web/app/routes/sitemap[.]xml.ts`, and related tests.
- **Acceptance criteria:** Spec requirements 1-9, 25 (partial docs if included); acceptance for ISO validation, production visibility across archive/detail/sitemap, dev preview, idempotent dry-run/apply backfill, list, publish, and publish refusals.
- **Verification:** `pnpm --filter @pokedojo/logic test`; `pnpm --filter @pokedojo/db test -- src/newsletter-schema.test.ts src/queries/newsletter.test.ts`; `pnpm --filter @pokedojo/scripts test` if added; `pnpm --filter web test` (new newsletter route/sitemap tests); `pnpm ops newsletter --help`; `pnpm lint`; `pnpm typecheck`; optional emulator smoke for `newsletter list`, `publish`, and `backfill-published` against seeded docs, asserting dry-run writes nothing and apply is idempotent.
- **Docs updates:** If this slice ships alone, update `docs/INDEX.md` newsletter row to mention published-only archive and ops list/publish commands. Otherwise fold into Slice 3 docs update.
- **Depends on:** None.
- **Rollback or stop:** Revert schema/helper/ops/web visibility changes; extra `publishedAt` fields are harmless to old readers. Stop if `publishedAt` validation breaks decode of existing docs or if backfill cannot run without changing old readers. Run backfill before deploying the visibility switch.

### Slice 2: Safe confirmed send and guarded stuck-send recovery

- **Value:** The operator can dry-run and confirm sends through `pnpm ops newsletter send`, failures cannot duplicate mail or silently lock editions, and stuck `sending` editions can be resolved with a guarded command.
- **Scope:** Extract testable send workflow with prerequisite checks (env/config presence for `MAILERSEND_API_KEY`, `MAILERSEND_FROM_EMAIL`, and `NEWSLETTER_UNSUBSCRIBE_SECRET`, edition exists, publishedAt, approved, successful render, and non-zero recipients), dry-run without `--confirm`, confirmed batch send with `sending`/`sent` transitions, definitive versus ambiguous failure classification, and completed batch/recipient reporting on partial failure. Config and render failures apply to both dry-run and confirmed paths and must exit non-zero with no provider call and no status write. Add `newsletter resolve <id> --status approved|sent --confirm` restricted to `sending`, setting `sentAt` for `sent`, with no provider call. Make `scripts/send-newsletter.mts` a thin wrapper delegating to the ops send path preserving `--dry-run`. Remove `apps/ingest/src/scripts/approve-newsletter.ts`. Excludes resumable checkpoints.
- **Touches:** `scripts/commands/newsletter.ts` (or a shared command module), new testable send workflow helper under `scripts/lib/` or an existing package, `packages/email/src/` only if error classification helpers are added there, `scripts/send-newsletter.mts`, `scripts/package.json` tests/deps if needed, delete `apps/ingest/src/scripts/approve-newsletter.ts`, tests for send/resolve/classification/config/render failures/wrapper dry-run.
- **Acceptance criteria:** Spec requirements 10-18 and related acceptance criteria for config/render preflight failures on dry-run and confirmed paths, zero-recipient refusal, dry-run, confirmed send, definitive rollback, HTTP 408/425/network/429/5xx/ambiguous staying `sending`, partial failure reporting, resolve guardrails, wrapper `--dry-run`, and script removal.
- **Verification:** targeted newsletter command/send tests (via `pnpm --filter @pokedojo/scripts test` if added, plus `pnpm --filter @pokedojo/email test` if touched) including explicit missing-config and render-failure tests on both dry-run and confirmed paths asserting non-zero exit, no provider call, and no status write; `pnpm lint`; `pnpm typecheck`; `pnpm test`; CLI smoke with fake/mocked provider layers or emulator seed covering dry-run no-write, zero-recipient refusal, config/render failure refusal, and resolve refusals; verify `scripts/send-newsletter.mts <id> --dry-run` still reads subscribers through `listWaitlistEmails` without a provider send.
- **Docs updates:** Update `docs/INDEX.md` newsletter signup/email delivery row to describe `pnpm ops newsletter` commands and wrapper compatibility. During implementation, update or close open issue #230 to reflect the delivered `publish`/`send`/`resolve` command surface and its `approve` replacement.
- **Depends on:** Slice 1 for `publishedAt` and publish state.
- **Rollback or stop:** Revert ops send/resolve changes and restore previous send script; keep wrapper compatibility. Stop if failure classification cannot distinguish provider rejection metadata from retries, or if the wrapper cannot delegate without duplicating send logic.

### Slice 3: Chronological newsletter archive and issue navigation

- **Value:** Readers see a clean published-only Dojo Dispatch journal grouped by month and year, with the latest issue featured and previous/next links on issue pages.
- **Scope:** Update `/newsletter` to group published editions by month/year using edition date, feature the latest issue, render cleaner cards and an explicit empty state, and hide internal `Sent`/`Sending`/`Approved` badges publicly. Sort published editions by edition id (`YYYY-MM-DD`) descending in the archive/navigation helper instead of relying on `listEditions`' `generatedAt` order, and use that same order for previous/next links. Update issue detail with previous/next published edition links and dev-only unpublished/draft indicator. Use shared `@pokedojo/ui` primitives and semantic tokens. Excludes topic/search/filter work.
- **Touches:** new pure archive/grouping helper under `apps/web/app/features/newsletter/` plus tests, `apps/web/app/routes/newsletter._index.tsx`, `apps/web/app/routes/newsletter.$editionId.tsx`, route/component tests, `docs/INDEX.md` rows and Technical Specs table.
- **Acceptance criteria:** Spec requirements 19-23, 25 and acceptance criteria for grouping, featured latest, empty state, hidden public internal badges, dev preview indicator, and previous/next links in edition-date order.
- **Verification:** `pnpm --filter web test` including new archive grouping and newsletter route tests with an explicit mismatched-`generatedAt` fixture proving archive and previous/next order follow edition id descending; `pnpm lint`; `pnpm typecheck`; `pnpm test`; Playwright `brand.spec.ts` and `account.spec.ts` with emulators; manual dev load of `/newsletter` and an issue page checking groups, featured issue, prev/next navigation, draft preview, and absence of internal Sent/Sending badges.
- **Docs updates:** `docs/INDEX.md`: update Newsletter/Newsletter signup rows and newsletter nice-to-have to mention published-only chronological archive and ops lifecycle commands; add a Technical Specs row for `docs/specs/2026-12-20-newsletter-publishing-and-archive.md`. Keep `CONTEXT.md` unchanged unless a durable term changes. Confirm issue #230 was updated or closed in Slice 2.
- **Depends on:** Slice 1 publication visibility. Can run in parallel with Slice 2 after Slice 1.
- **Rollback or stop:** Revert archive UI and grouping helper; visibility remains correct through Slice 1. Stop if existing published editions decode differently or grouping changes issue links.

## Risks and stop points

- **Backfill order:** Run `pnpm ops newsletter backfill-published --apply` before deploying new visibility code so existing editions and sitemap URLs remain visible. Firestore old readers ignore extra properties, so backfill can run first.
- **Ambiguous provider failures:** `sendBulk` retries 429/5xx internally; never reset to `approved` on ambiguous errors. Treat 408/425/timeout/network/5xx/429/malformed response as `sending` and require `resolve`.
- **Zero recipients:** Refuse before marking `sending`; a zero-recipient send must never mark an edition `sent`.
- **Sitemap leak:** Apply the same production visibility helper to `sitemap[.]xml.ts` and cover it with tests.
- **Compatibility wrapper:** Keep `scripts/send-newsletter.mts --dry-run` working while delegating to ops send, preserving the active homepage spec.
- **50-edition window:** `listEditions` still limits to 50; record pagination as a follow-up if the archive grows past that.
- **No manual production sends in tests:** Use mocked provider layers or emulator fixtures, never send real email from tests.

## Out of scope

- Topic index, search, filters, or tags.
- Resumable per-batch or per-recipient send checkpoints and delivery logs.
- Web admin UI or moving MailerSend into `apps/web`.
- Scheduled email sends.
- Edition content editing through the ops CLI.
- Source selection fixes such as #234.
- Unifying scheduled pipeline document shape with `curate-newsletter.ts`.
- Subscriber segmentation or preference management.
