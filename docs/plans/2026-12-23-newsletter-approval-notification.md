---
title: Newsletter Draft Ready notification
status: active
date: 2026-12-23
---

# Newsletter Draft Ready notification

## Ticket

Direct user request, 2026-12-23. No GitHub issue yet.

The weekly newsletter pipeline saves a curated draft to Firestore, but nothing tells Chris it is ready. Today the only discovery paths are checking Firestore or running `pnpm ops newsletter list`, so a Thursday draft can sit unnoticed until someone remembers to look.

Intended outcome: when the scheduled newsletter pipeline saves a curated draft, Chris gets one short email saying the edition is ready for approval, with the date, counts, and publish command. A failed notification is retried by Cloud Scheduler instead of disappearing silently.

Done when a scheduled newsletter run delivers the Draft Ready email, a rerun after a failed send recovers without duplicating a successful send, and pre-existing or already-notified editions stay silent.

## Scope and non-goals

In scope:

- Optional `approvalNotifiedAt` timestamp on `newsletter_editions`.
- A minimal Draft Ready email template and render helper in `@pokedojo/email`.
- A notification service in `apps/ingest` that sends through the existing `MailerSendClient.sendEmail`.
- Sink behavior that notifies for a newly written draft and retries for a draft from the current run that is still missing `approvalNotifiedAt`.
- Transform handler wiring for MailerSend config, client, and approval recipient.
- An `@pokedojo/email` dependency on `apps/ingest`.
- Pulumi env wiring on the ingest Cloud Run service for `MAILERSEND_API_KEY`, `MAILERSEND_FROM_EMAIL`, and `NEWSLETTER_APPROVAL_EMAIL` sourced from the existing `alertEmail` secret.
- Tests and current-state docs updates.

Non-goals:

- Notifying for drafts written by the manual `apps/ingest/src/curate-newsletter.ts` script.
- A web admin approval UI, hosted draft preview, or links to an unpublished archive route.
- Rich digest content such as headlines, blurbs, or source links.
- An ops command to manually resend the notification.
- Changing the newsletter schedule, publish/send/resolve commands, archive, sitemap, or subscriber waitlist behavior.
- Backfilling old drafts or notifying them.
- Slack, webhook, or other push channels.
- A pending-draft sweep outside the editions produced by the current pipeline run.

## Behavior and systems model

Actors: Cloud Scheduler job `pokedojo-newsletter-weekly`, the ingest Cloud Run service at `/transform/newsletter`, the newsletter pipeline sink, MailerSend, and the operator inbox behind `alertEmail`.

1. Cloud Scheduler calls `/transform/newsletter` every Thursday at 14:00 UTC, unchanged.
2. The pipeline runs cluster, rank, and write passes, then calls the newsletter sink with the edition outputs.
3. For each edition in the current run, the sink transaction reads `newsletter_editions/{id}`. If absent it writes the existing draft fields exactly as today. If present it leaves the document untouched, as today.
4. After the transaction, the sink determines whether notification is pending for that edition: the stored document has `status === "draft"` and no `approvalNotifiedAt`.
5. When pending, the sink calls the Draft Ready notifier once for the edition. The notifier renders and sends one MailerSend email to the configured approval recipient.
6. On a successful send, the sink writes `approvalNotifiedAt` as the current ISO timestamp on the edition document.
7. Config, render, provider, or marker-write failures surface as typed errors from the sink. `/transform/newsletter` returns 500, so Cloud Scheduler retries the run with its existing backoff. The draft remains saved without `approvalNotifiedAt`.
8. On retry, the pipeline passes run again, the sink finds the existing draft, still treats it as pending because `approvalNotifiedAt` is unset, and attempts the email again. The draft document and creator appearance rows are not rewritten.
9. An edition that is already `approved`, `sending`, or `sent`, or that already has `approvalNotifiedAt`, produces no email.
10. Old drafts from earlier dates never enter the sink's output list, so they produce no email and need no backfill.

Failure paths:

- Missing MailerSend API key, sender, or approval recipient fails with a config error before any provider call.
- Render failure fails before any provider call.
- MailerSend HTTP or network failure becomes a notifier error after the client's own retry policy, leaving the marker unset.
- Email succeeds but writing `approvalNotifiedAt` fails, which fails the run; the retry may send a duplicate email. This is the accepted duplicate window.
- Overlapping scheduler deliveries can also send a duplicate email because both can observe an unnotified draft. This is accepted.

## Approach and tradeoffs

Send a MailerSend email from the ingest service after the sink saves a draft, and persist `approvalNotifiedAt` on the edition so a retry can recover a missed send.

This fits the repo because `@pokedojo/email` already exposes a single-recipient `sendEmail` with retry handling, `apps/ingest` is the only cloud service writing newsletter drafts to Firestore, and the newsletter sink already inspects whether the edition document exists. The existing Cloud Scheduler retry loop gives recovery without new queues or schedulers.

Accepted tradeoffs:

- A duplicate email is possible if the marker write fails after a successful send or overlapping runs both observe an unnotified draft.
- Retrying a failed notification reruns the Gemini passes because the pipeline has no checkpoint before the sink.
- The email cannot link to the unpublished draft page, because production hides editions without `publishedAt`.
- `apps/ingest` gains a token dependency and three runtime env values, including two new Pulumi secrets.

## Decisions

- **Delivery channel (Chris, 2026-12-23):** MailerSend email from the ingest service. Reason: editorial handoff gets a proper email, reusing the existing `sendEmail`. Rejected: GCP Monitoring alert on a log line (reads like an incident, generic content), webhook ping (new integration), CLI-only surfacing.
- **Failure and retry state (Chris, 2026-12-23):** persist optional `approvalNotifiedAt` on the edition and let scheduler retries recover. Reason: reuses the existing retry loop and matches optional lifecycle timestamps `publishedAt` and `sentAt`. Rejected: best-effort failure alert, log only.
- **Trigger scope (Chris, 2026-12-23):** scheduled Thursday pipeline only. Reason: that is the run nobody is watching; manual `curate-newsletter` runs happen at the keyboard. Rejected: sharing the notifier with the local script.
- **Email content (Chris, 2026-12-23):** minimal ping with edition date, counts, and publish command. Reason: shortest durable content that tells you the draft exists and how to act. Rejected: compact digest with headlines, rich digest with blurbs and links.
- **Recipient (Chris, 2026-12-23):** reuse the existing `alertEmail` Pulumi secret as `NEWSLETTER_APPROVAL_EMAIL`. Reason: single operator inbox, one less secret, sender distinguishes it from monitoring alerts. Rejected: dedicated `newsletterNotifyEmail` secret.
- **No glossary term or ADR:** no new domain concept or hard-to-reverse architectural decision beyond the spec record.

## Rejected alternatives

- **GCP Monitoring alert on a structured log line:** minimal code and reuses the alert channel, but sends incident-style mail and keeps no state on the edition.
- **Webhook ping (Slack, Discord, ntfy):** phone push, but adds a new integration and secret not present in the repo.
- **Log only on send failure:** least work, but a missed handoff would only be noticed by checking Firestore or the ops list.
- **Shared notifier for `curate-newsletter.ts`:** covers the manual script, but requires MailerSend credentials in a local shell script path and a second layer composition for a rare workflow.
- **New Firestore collection or outbox:** clean event log, but heavier than one optional field on the edition for a single weekly email.
- **Web admin approval screen or hosted draft preview:** larger auth and web email boundary; contradicted the shipped CLI-first newsletter publishing model.

## Repo facts

- `infra/ingest.ts:845-869` defines `pokedojo-newsletter-weekly` at `0 14 * * 4` with `Etc/UTC`, 900s deadline, 3 retries, and POST to `/transform/newsletter`.
- `apps/ingest/src/transform/newsletter/pipeline.ts:55-70` builds the pipeline with cluster, rank, write passes and `createNewsletterSink(db)`.
- `apps/ingest/src/transform/newsletter/sink.ts:23-99` writes `newsletter_editions/{id}` in a transaction only when absent, sets status `draft`, and writes creator appearances in the same transaction. It knows per edition whether it wrote.
- `apps/ingest/src/transform/transformer-runner.ts:141-184` runs passes, calls the sink when not failed, logs `Sink wrote N docs`, and saves the watermark.
- `apps/ingest/src/handlers/transform.ts:44-57` creates the newsletter pipeline from the shared Firestore client; the handler layer stack is at lines 123-151.
- `packages/db/src/newsletter-schema.ts:53-68` defines optional ISO-validated `publishedAt`, optional `sentAt`, and status `draft | approved | sending | sent`.
- `packages/email/src/mailersend.ts:5-43` exposes `sendBulk` and single-recipient `sendEmail`; `packages/email/src/mailersend-live.ts:83-114` implements retry for 429 and 5xx and maps provider errors.
- `apps/ingest/package.json` has no `@pokedojo/email` dependency today.
- `infra/ingest.ts:210-226` lists ingest service env values; only `YOUTUBE_API_KEY` is a Pulumi secret, and no MailerSend values exist there.
- `infra/Pulumi.dev.yaml:5-8` stores encrypted `youtubeApiKey` and `alertEmail`; `infra/ingest-monitoring.ts:19-29` consumes `alertEmail` for the GCP Monitoring email channel.
- `scripts/commands/newsletter.ts:116-151` implements `list` and `publish`; publish sets `publishedAt` and moves a draft to `approved`.
- `docs/specs/2026-12-20-newsletter-publishing-and-archive.md:34-38` states unpublished editions are hidden in production until `publishedAt` is set, which is why the email has no archive link.
- Existing tests: `apps/ingest/src/transform/newsletter/__tests__/sink.test.ts` uses a mock transaction Firestore; `packages/db/src/newsletter-schema.test.ts` covers `publishedAt` validation; `packages/email/src/templates/newsletter-edition.test.tsx` renders templates.

## Slices

### Slice 1: Draft Ready email on the weekly newsletter run

- **Value:** A newly saved weekly draft sends one Draft Ready email. A failed send fails the run and a rerun recovers it, while editions that already have `approvalNotifiedAt` or are not drafts stay silent.
- **Scope:** Add optional `approvalNotifiedAt` schema field. Add Draft Ready template and render helper to `@pokedojo/email`. Add `DraftApprovalNotifier` service and live layer in `apps/ingest` using `MailerSendClient.sendEmail`. Extend the newsletter sink to check the stored edition, call the notifier when pending, set `approvalNotifiedAt` on success, and fail with typed errors on notification or marker failure. Thread the notifier through `createNewsletterPipeline` and the transform handler. Add `@pokedojo/email` dependency to `apps/ingest`. Add tests for schema, template, notifier config/provider errors, sink new/existing/already-notified/non-draft/mixed-batch paths, failure and retry behavior, and infra env regression.
- **Behavior and failure paths:** As described in Behavior and systems model. No email for manual `curate-newsletter` drafts or old editions outside the current run.
- **Acceptance criteria:** Spec requirements 1 through 18 pass.
- **Verification:** `pnpm --filter @pokedojo/db test -- src/newsletter-schema.test.ts`; `pnpm --filter @pokedojo/email test`; `pnpm --filter @pokedojo/ingest test -- src/transform/newsletter/__tests__/sink.test.ts src/transform/newsletter/__tests__/notify.test.ts`; `pnpm lint`; `pnpm typecheck`; `pnpm test`.
- **Docs updates:** None in this slice; docs updates land with the rollout slice so the index reflects shipped behavior.
- **Depends on:** None.
- **Rollback or stop:** Revert the ingest/email/schema code and dependency. The optional `approvalNotifiedAt` field is harmless to old readers. Stop if `apps/ingest` cannot depend on `@pokedojo/email` without a cycle, or if surfacing the notification error through `PipelineSink` forces behavior changes in unrelated pipelines.

### Slice 2: Wire the ingest service and record the shipped workflow

- **Value:** The deployed Thursday run has MailerSend credentials and the approval recipient, so the Draft Ready email is delivered in production, and the project index reflects it.
- **Scope:** Add `MAILERSEND_API_KEY`, `MAILERSEND_FROM_EMAIL`, and `NEWSLETTER_APPROVAL_EMAIL` to the ingest Cloud Run service in `infra/ingest.ts`, sourcing the first two from new Pulumi secrets and the third from the existing `alertEmail` secret. Record required Pulumi config values for deployment. Update `docs/INDEX.md` newsletter feature rows and add the spec to the Technical Specs table. Keep `apps/web` free of MailerSend secrets and `@pokedojo/email`.
- **Behavior and failure paths:** Deploying without the new Pulumi secrets fails at runtime with a config error and scheduler retries; set secrets before deploy. Removing the env values disables notification without affecting draft writing.
- **Acceptance criteria:** Spec requirements 19 through 22 pass.
- **Verification:** `pnpm lint`; `pnpm typecheck`; `pnpm test`; `cd infra && pulumi preview --stack dev` shows only the three env entries on `pokedojo-ingest` and the newsletter schedule unchanged; confirm `infra/web.ts` still has no MailerSend env and `apps/web/package.json` has no `@pokedojo/email`.
- **Docs updates:** `docs/INDEX.md` Newsletter and Newsletter signup rows plus a Technical Specs row for `docs/specs/2026-12-23-newsletter-approval-notification.md`. No `CONTEXT.md` change.
- **Depends on:** Slice 1.
- **Rollback or stop:** Revert the Pulumi env additions (and code if needed). Extra Pulumi config values are inert without the env wiring. Stop if secrets cannot be set in the deployment environment or if `pulumi preview` shows unrelated resource changes.

## Risks and stop points

- **Duplicate email:** marker write failure after send or overlapping scheduler deliveries can duplicate the Draft Ready email. Accepted; the marker is set after a successful send so the miss case wins over the duplicate case.
- **Retry cost:** a notification failure causes scheduler retries to rerun the LLM passes. Sandbox/scheduler timeout is 900s with up to 3 retries; the run normally takes 3 to 5 minutes.
- **Missing config at deploy:** the notifier returns a config error and `/transform/newsletter` returns 500 until secrets are set. Existing ingest error alerts provide a fallback signal.
- **Unpublished draft has no link:** keep the email to text facts and the publish command rather than linking to a 404 page.
- **Manual curate gap:** locally curated drafts produce no email by design. Revisit only if that path becomes a walk-away workflow.
- **No real email in tests:** use fake notifier or fake MailerSend layers and emulator fixtures; never send real email from tests.

## Open questions

None.
