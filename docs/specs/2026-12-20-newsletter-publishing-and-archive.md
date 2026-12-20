---
title: Newsletter publishing workflow and chronological archive
status: shipped
date: 2026-12-20
---

# Newsletter publishing workflow and chronological archive

## Problem

Dojo Dispatch editions have one Firestore `status` field (`draft`, `approved`, `sending`, `sent`) that currently drives both web visibility and email delivery. The web routes hide only `draft`, so approving an edition for email also exposes it on the public archive before anyone explicitly publishes it. The sitemap reads the same list and also exposes unpublished editions. There is no `publish` step and no single ops surface for reviewing, publishing, or sending issues. Approval lives in `apps/ingest/src/scripts/approve-newsletter.ts` and sending lives in `scripts/send-newsletter.mts`.

The sender has a failure trap: it marks an edition `sending` before the first MailerSend batch and aborts reruns when status is `sending`. A failed batch leaves the issue locked with no clear recovery message. MailerSend retries 429 and 5xx responses inside `sendBulk`, so a failed call does not always prove nothing was accepted. Resetting blindly on error could duplicate up to a batch of emails.

The public archive at `/newsletter` is a flat newest-first list of 26 editions showing date, intro, section count, and story count. It has no month/year grouping, featured latest issue, or previous/next issue navigation, and it displays internal `Sent` and `Sending` status badges to readers.

## Goals and success signals

- Web publication is independent from email delivery. An edition can be published to the public archive without sending email, and sending email is a separate explicit action.
- The operator can list, preview/dry-run, publish, send, and resolve stuck sends through one `pnpm ops newsletter` command group instead of ad hoc scripts or direct Firestore edits.
- A failed send cannot silently lock an edition or risk duplicate mail. Definitive pre-accept failures return to `approved`; ambiguous or partial failures stay `sending` with a guarded recovery command.
- Readers see a readable chronological journal grouped by month and year, with the latest issue featured and previous/next links on issue pages.
- MailerSend stays CLI-only. The web app gains no email package dependency, MailerSend secret, or admin surface.
- Existing public editions remain visible after the change, existing drafts remain hidden, and `/sitemap.xml` lists only published editions.

## Users and use cases

- **Operator (Chris):** reviews the weekly draft, publishes it to the public archive, sends the Dojo Dispatch email later or on the same day, and resolves an ambiguous send after checking MailerSend.
- **Reader:** browses past Dojo Dispatch issues by month, opens an issue, and moves to the previous or next issue.
- **Newsletter subscriber:** continues to receive one email per approved edition with a signed unsubscribe link.

## Requirements

1. Newsletter edition documents support an optional ISO 8601 timestamp string `publishedAt`, while `status` continues to represent email delivery state (`draft`, `approved`, `sending`, `sent`).
2. `publishedAt` is validated as a parseable ISO 8601 date-time string during schema decode; malformed values are dropped with a warning by list/sitemap `decodeFirestoreDocs` readers and surface as `FirestoreDecodeError` from `getEdition`, which the detail route maps to 404.
3. Public `/newsletter` and `/newsletter/:editionId` routes treat an edition as published only when `publishedAt` is present.
4. Editions with status `draft` or `approved` and no `publishedAt` are hidden from production readers. Development preview must render draft and approved unpublished editions with an unpublished/draft indicator.
5. `/sitemap.xml` includes newsletter edition URLs only for published editions.
6. Existing non-draft editions without `publishedAt` are backfilled with `publishedAt = sentAt ?? generatedAt` by an idempotent ops backfill command: `pnpm ops newsletter backfill-published` reports candidates without writing, and `pnpm ops newsletter backfill-published --apply` writes missing values.
7. `pnpm ops newsletter list` lists recent editions with edition id, email status, `publishedAt`, `sentAt`, section count, and story count.
8. `pnpm ops newsletter publish <id>` sets `publishedAt` to the current ISO timestamp and moves a draft edition to `approved`.
9. Publish refuses already published, `sending`, and `sent` editions with a clear message and makes no partial update.
10. `pnpm ops newsletter send <id>` validates that the edition exists, has `publishedAt` set, has status `approved`, renders successfully, and has at least one subscribed recipient before any status write; missing edition, unpublished/unapproved status, config, render, or zero-recipient failures exit non-zero without sending or changing status.
11. Send without `--confirm` acts as a dry run: it validates prerequisites, renders the email batch, prints edition id, subject, and recipient count, sends nothing, and changes no status.
12. Send with `--confirm` marks the edition `sending`, sends through the existing per-recipient MailerSend bulk path, and marks it `sent` with `sentAt` on success.
13. After the `sending` write, send classifies failures as definitive pre-accept rejections (non-retryable 4xx provider rejection other than HTTP 408 or 425 before any batch is accepted) versus ambiguous failures (network error, timeout, HTTP 408, HTTP 425, 429, 5xx, malformed response, or any failure after a batch was accepted).
14. On a definitive pre-accept rejection after the `sending` write, send resets status to `approved` and exits non-zero with a clear error.
15. On an ambiguous or partial failure, send leaves status `sending` and reports completed batch count, recipient count, and the error so an operator does not duplicate mail.
16. `pnpm ops newsletter resolve <id> --status approved|sent --confirm` recovers an edition stuck in `sending` without sending email; it requires `--confirm`, refuses non-`sending` editions, warns the operator to check MailerSend first, sets `sentAt` when resolving to `sent`, and makes no provider call.
17. The standalone approve script is removed, and `scripts/send-newsletter.mts` becomes a thin compatibility wrapper delegating to `pnpm ops newsletter send` so its documented `--dry-run` usage keeps working; only the ops commands implement publish and send behavior.
18. MailerSend remains CLI-only: no `@pokedojo/email` dependency in `apps/web`, no MailerSend credentials in web infrastructure, and no web admin UI in this pass.
19. `/newsletter` lists only published editions, ordered newest first by edition date (`YYYY-MM-DD` id), grouped by month and year using the edition date.
20. `/newsletter` features the latest published edition and renders an explicit empty state when no editions are published.
21. Public archive and issue pages do not display internal `Sent`, `Sending`, or `Approved` status badges. Draft/unpublished indicators appear only in development preview.
22. Issue detail pages link to the previous and next published editions in chronological order and omit navigation when there is no neighbor.
23. Archive and issue navigation uses Router links and `@pokedojo/ui` primitives with semantic tokens only.
24. Automated tests cover `publishedAt` schema handling and ISO validation, production visibility and sitemap rules, development unpublished preview, idempotent backfill, ops list/publish/send/preview/resolve guardrails, definitive versus ambiguous failure classes, partial failure handling, archive grouping/featured/empty state, previous/next navigation, and existing signup/unsubscribe behavior.
25. Current-state docs reflect the new ops newsletter commands and published-only archive behavior.

## Acceptance criteria

- [ ] Adding a valid ISO `publishedAt` to a newsletter edition document decodes cleanly; documents without the field still decode; malformed `publishedAt` is dropped with a warning from list/sitemap readers and returns 404 from the detail route.
- [ ] In production, an edition with status `approved` and no `publishedAt` returns no public archive entry, 404s on its detail route, and is absent from `/sitemap.xml`.
- [ ] In production, an edition with `publishedAt` renders on `/newsletter`, renders its detail route, and appears in `/sitemap.xml`.
- [ ] In development preview, draft and approved editions without `publishedAt` render with a visible unpublished/draft indicator.
- [ ] Running `pnpm ops newsletter backfill-published` reports counts without writing; running `pnpm ops newsletter backfill-published --apply` sets `publishedAt = sentAt ?? generatedAt` on non-draft editions missing the field and is safe to run again without changing existing values.
- [ ] `pnpm ops newsletter list` prints recent editions with status, publication date, sent date, and section/story counts.
- [ ] `pnpm ops newsletter publish <id>` sets `publishedAt` and status `approved` on a draft edition; it refuses already published, `sending`, and `sent` editions without partial writes.
- [ ] `pnpm ops newsletter send <id>` without `--confirm` renders and reports the would-be send with no provider call, no status write, and no send.
- [ ] `pnpm ops newsletter send <id>` refuses unpublished, unapproved, prerequisite/config/render-failing, and zero-recipient editions without sending or changing status; zero-recipient refusal exits non-zero.
- [ ] `scripts/send-newsletter.mts <id> --dry-run` still validates through the ops send path without sending or changing status.
- [ ] A confirmed send marks `sending`, sends through the existing bulk path, then marks `sent` with `sentAt`.
- [ ] A definitive pre-accept rejection after the `sending` write (for example non-retryable 4xx other than 408 or 425) resets status to `approved` and exits non-zero with a clear error.
- [ ] Ambiguous first-batch failures (network, timeout, HTTP 408, HTTP 425, 429, 5xx, malformed response) leave status `sending` and report zero accepted batches.
- [ ] A failure after an accepted batch leaves status `sending` and reports completed batch and recipient counts.
- [ ] `pnpm ops newsletter resolve <id> --status approved|sent --confirm` only changes editions currently in `sending`, requires confirmation, sends no email, sets `sentAt` for `sent`, and refuses other statuses.
- [ ] The old approve script is removed and `scripts/send-newsletter.mts` delegates to `pnpm ops newsletter send` so its documented `--dry-run` usage keeps working; only the ops commands implement approve/publish/send behavior.
- [ ] `apps/web/package.json` has no `@pokedojo/email` dependency, `infra/web.ts` has no MailerSend secret, and web has no new admin route.
- [ ] `/newsletter` renders published editions grouped by month and year, newest first, with the latest edition featured and an explicit empty state when none exist.
- [ ] Public archive and detail pages do not show internal `Sent`, `Sending`, or `Approved` badges.
- [ ] Issue detail pages render previous and next links only when neighboring published editions exist.
- [ ] Automated tests cover ops list/publish/preview/send/resolve, backfill, sitemap visibility, archive grouping/featured/empty state, previous/next navigation, and publishedAt schema validation; existing homepage signup, unsubscribe, email template, and send batch tests continue to pass.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, and relevant web E2E specs pass.
- [ ] Current-state docs describe the ops newsletter commands and the published-only archive.

## Non-goals

- Topic-first archive browsing, archive search, filters, or tags.
- Resumable per-batch send checkpoints or per-recipient delivery logging.
- Automatic retry or auto-resolution of ambiguous sends.
- A web admin UI or moving MailerSend into `apps/web`.
- Automated scheduled email sends.
- Editing edition content or story copy through the ops CLI.
- Fixing source selection gaps such as #234.
- Unifying the scheduled pipeline's Firestore document shape with the manual `curate-newsletter.ts` path.
- Subscriber segmentation or email preference management.

## Decisions

- **Publication model (Chris, 2026-12-20):** separate web publication from email delivery using `publishedAt`; `status` remains the email lifecycle. Reason: keeps archive visibility independent from sending and prevents approval from leaking an edition. Rejected: reusing `status` as both web and email state because approved-unpublished editions become public and cannot be staged.
- **Publishing surface (Chris, 2026-12-20):** build `pnpm ops newsletter` first on the existing Effect ops CLI; keep the web archive reader-facing and MailerSend CLI-only. Reason: ops CLI already exists, avoids admin auth and MailerSend web secrets, and matches issue #230's intent. Rejected: web admin or hybrid web publish because both require new auth and cross the current web email boundary; rejected ad hoc scripts because they already drifted.
- **Issue #230 handling:** this spec implements #230's newsletter lifecycle command intent but replaces `approve` with `publish` and adds `resolve` for stuck sends. Update or close #230 during implementation rather than maintaining a duplicate `approve` command.
- **Archive organization (Chris, 2026-12-20):** chronological journal is the first pass: month/year grouping, featured latest issue, cleaner cards, hidden internal status badges, and previous/next links. Reason: works with existing fields and fixes the reader experience now. Rejected: topic-first browsing and search because they need category normalization and more UI/query work first.
- **Send safety (Chris, 2026-12-20):** safe minimal send now, with explicit confirmation, conservative rollback only on definitive pre-accept rejection, clear ambiguous/partial-failure reporting, and resumable checkpoints deferred. Reason: avoids duplicate sends while keeping this pass small. Rejected: automatic reset on any error (can duplicate accepted batches), automatic retry/resume (larger checkpoint design), and leaving the existing stuck-send behavior.
- **Recovery command (Chris, 2026-12-20):** add guarded `pnpm ops newsletter resolve <id> --status approved|sent --confirm` for `sending` editions only. Reason: gives an auditable recovery path without direct Firestore edits; operator checks MailerSend before resolving. Rejected: manual runbook only (error-prone), and resumable checkpoints now (out of scope).
- **Approval gate (Chris, 2026-12-20):** publishing an edition also moves a draft to `approved`; sending remains a separate confirmed command. Reason: one editorial gate, one explicit delivery gate. Rejected: separate `approve` command because it adds ceremony after publish; rejected send auto-publishing because it re-couples web and email.
- **Backfill:** existing non-draft editions get `publishedAt = sentAt ?? generatedAt` through `pnpm ops newsletter backfill-published` (dry run) and `pnpm ops newsletter backfill-published --apply` (write). Reason: older readers ignore excess properties, so the field can be written before new web visibility code deploys, with no destructive migration.
- **No new collection:** `publishedAt` is an optional field on `newsletter_editions`; no subscriber or edition migration beyond the backfill.
- **Stale script cleanup:** remove the standalone approve script and make `scripts/send-newsletter.mts` a thin compatibility wrapper delegating to `pnpm ops newsletter send` (preserving its documented `--dry-run` contract from the homepage spec). Reason: one implementation surface without breaking the shipped homepage spec or docs. Rejected: deleting the send script outright because active `docs/specs/2026-12-19-public-homepage-refresh.md` and `docs/INDEX.md` still reference its `--dry-run` path.

## Open questions

None.

## Risks and rollback

- **Visibility regression during rollout:** if new web code requires `publishedAt` before backfill runs, the archive and sitemap could look empty. Mitigation: run the idempotent backfill before deploying the visibility change, keep legacy decode compatibility covered in tests, and verify `/newsletter` and `/sitemap.xml` after rollout.
- **Sitemap leak:** `sitemap[.]xml.ts` currently lists all `listEditions()` results. Mitigation: apply the same published-only visibility helper to the sitemap and test hidden drafts/approved editions there.
- **Ambiguous send outcome:** a failed `sendBulk` may already have been accepted by MailerSend because of internal retries or network loss. Mitigation: classify only definitive pre-accept rejections as safe to reset; leave ambiguous and partial failures in `sending`, report counts, and require `resolve` after checking MailerSend.
- **Resolution mistake:** `resolve` could mark the wrong state. Mitigation: only allow `sending` editions, require `--status` and `--confirm`, send no email, warn to check MailerSend first, and cover refusal paths in tests.
- **Public status leakage:** issue pages currently show `Sent` and `Sending`. Mitigation: remove public internal badges and keep unpublished/draft indicators dev-only.
- **Query limit:** `listEditions` currently reads the latest 50 by `generatedAt`. Mitigation: keep the 50-edition window for this pass, with a follow-up for pagination if the archive grows.
- **Rollback:** revert the web visibility/archive changes and ops command wiring. Extra `publishedAt` fields are ignored by older readers, so no destructive rollback is needed.
