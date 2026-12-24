---
title: Newsletter Draft Ready notification
status: active
date: 2026-12-23
---

# Newsletter Draft Ready notification

## Source

- Ticket: Direct user request, 2026-12-23. No GitHub issue yet.
- Plan: `docs/plans/2026-12-23-newsletter-approval-notification.md`
- Glossary and ADRs: `CONTEXT.md` newsletter terms only; no new term or ADR. Publishing behavior from `docs/specs/2026-12-20-newsletter-publishing-and-archive.md`.

## Change summary

When the scheduled weekly newsletter pipeline writes a draft edition, the ingest service sends one short Draft Ready email through MailerSend to the operator address carried by `alertEmail`. The edition gains an optional `approvalNotifiedAt` timestamp, written after a successful send. A failed send leaves the timestamp unset and fails the pipeline request so Cloud Scheduler retries; a retry re-attempts the email for the existing draft without rewriting it. Editions that are already notified or not in `draft` status send nothing. Manual `curate-newsletter` drafts remain silent.

## Code touchpoints

- `packages/db/src/newsletter-schema.ts`: add optional `approvalNotifiedAt` to `NewsletterEditionDocSchema`, validated with the same ISO date-time filter used by `NewsletterPublishedAtSchema` (lines 33-53). Keep the existing exported `NewsletterPublishedAtSchema` name and export surface unchanged. `NewsletterEditionDoc` automatically includes the optional field.
- `packages/db/src/newsletter-schema.test.ts`: add valid and malformed `approvalNotifiedAt` decode tests beside the `publishedAt` tests (lines 48-78).
- `packages/email/src/templates/draft-ready.tsx`: new minimal email template taking edition id, section count, story count, and publish command. Text and HTML contain only the subject facts and command; no news links or archive URL.
- `packages/email/src/render.ts`: add `renderDraftReadyEmail` beside `renderEditionEmail` (lines 10-30), returning `{ html, subject, text }` and mapping render failures to `EmailRenderError`.
- `packages/email/src/index.ts`: export `renderDraftReadyEmail`, the draft-ready template, and its subject helper/types (lines 1-17).
- `packages/email/src/templates/draft-ready.test.tsx` or extension of existing email tests: cover subject, counts, publish command, and absence of digest/link content.
- `apps/ingest/src/transform/newsletter/notify.ts`: new `DraftApprovalNotifier` service tag, `DraftApprovalNotificationError` tagged error, recipient tag/config, and live layer over `MailerSendClient` from `@pokedojo/email`.
- `apps/ingest/src/transform/newsletter/sink.ts`: extend `createNewsletterSink(db, notifier)` (currently line 23 takes only `db`). Each edition transaction returns whether the document existed and the stored status/marker fields needed after commit. After the transaction, call the notifier for pending drafts and write `approvalNotifiedAt` on success. Map marker-write failures to `SinkWriteError` with collection and edition id context. Keep creator appearance behavior unchanged (lines 40-75).
- `apps/ingest/src/transform/newsletter/pipeline.ts`: `createNewsletterPipeline(db, notifier)` threads the notifier into `createNewsletterSink` (lines 64-71). `newsletterPipeline` export stays unchanged for tests and registry.
- `apps/ingest/src/transform/types.ts`: widen `PipelineSink.write` error type (line 123-128) to include `DraftApprovalNotificationError` so the failure is explicit and cannot be swallowed.
- `apps/ingest/src/transform/transformer-runner.ts`: widen the runner error union (`BigQueryReadError | PassExecutionError | SinkWriteError | WatermarkError`, line 55) to include `DraftApprovalNotificationError`. Sink write remains before watermark update (lines 154-184).
- `apps/ingest/src/handlers/transform.ts`: obtain the notifier (or provide the MailerSend/notifier layers) and pass it to `createNewsletterPipeline` (lines 49-57). Add the notifier/MailerSend layers to the handler pipe (lines 123-132) using env values from `process.env`. Missing env does not fail unrelated pipelines; it fails as a config error when a notification is attempted.
- `apps/ingest/package.json`: add `@pokedojo/email` as a workspace dependency.
- `apps/ingest/src/transform/newsletter/__tests__/sink.test.ts`: extend the mock Firestore to support document reads and `approvalNotifiedAt` updates, and add the sink notification tests.
- `apps/ingest/src/transform/newsletter/__tests__/notify.test.ts`: new notifier unit tests with a fake `MailerSendClient`.
- `apps/ingest/src/transform/newsletter/__tests__/pipeline.test.ts` or a sibling infra regression test: read `infra/ingest.ts` and assert the three new env names are on the ingest service while the newsletter schedule stays `0 14 * * 4` (existing schedule test at lines 113-152).
- `infra/ingest.ts`: add env entries to the ingest Cloud Run service around lines 210-226: `MAILERSEND_API_KEY` from `config.requireSecret("mailerSendApiKey")`, `MAILERSEND_FROM_EMAIL` from `config.requireSecret("mailerSendFromEmail")`, and `NEWSLETTER_APPROVAL_EMAIL` from `config.requireSecret("alertEmail")`. Keep the scheduler block at lines 845-869 unchanged.
- `docs/INDEX.md`: update Newsletter and Newsletter signup rows and add the spec row to Technical Specs (lines 128-150). Leave `CONTEXT.md` unchanged.

## Data and interface shapes

Firestore `newsletter_editions` document gains one optional field:

```ts
// packages/db/src/newsletter-schema.ts
approvalNotifiedAt: S.optional(NewsletterPublishedAtSchema)
```

`approvalNotifiedAt` is an ISO 8601 date-time string. Absent means no approval notification has succeeded. Existing documents without the field decode unchanged. Malformed values follow existing `decodeFirestoreDocs` behavior for lists (drop with warning) and `getEdition` behavior (surface `FirestoreDecodeError`).

Ingest notifier interfaces:

```ts
// apps/ingest/src/transform/newsletter/notify.ts
export type DraftApprovalNotificationKind = "config" | "provider" | "render";

export class DraftApprovalNotificationError extends Data.TaggedError(
  "DraftApprovalNotificationError",
)<{
  readonly cause?: unknown;
  readonly editionId: string;
  readonly kind: DraftApprovalNotificationKind;
  readonly message: string;
}> {}

export interface DraftApprovalEdition {
  readonly id: string;
  readonly sections: readonly {
    readonly stories: readonly unknown[];
  }[];
}

export interface DraftApprovalNotifierService {
  readonly notifyDraftReady: (
    edition: DraftApprovalEdition,
  ) => Effect.Effect<void, DraftApprovalNotificationError>;
}

export const DraftApprovalNotifier = Context.GenericTag<DraftApprovalNotifierService>(
  "@pokedojo/DraftApprovalNotifier",
);

export interface DraftApprovalRecipientConfig {
  readonly recipientEmail: string;
}
```

Notifier inputs are `DraftApprovalNotifier` requiring `MailerSendClient` (`@pokedojo/email`), `MailerSendConfig`, and `DraftApprovalRecipientConfig`. `MailerSendConfig.fromName` is `"PokeDojo"`. The subject is `Dojo Dispatch <editionId> draft ready for approval`. The body is plain text and minimal HTML with:

```
Edition: <editionId>
Sections: <sectionCount>
Stories: <storyCount>

The draft is not public until you publish it:
pnpm ops newsletter publish <editionId>
```

Notifier behavior:

- `apiKey`, `fromEmail`, or `recipientEmail` missing or blank returns `DraftApprovalNotificationError` with `kind: "config"` before any `sendEmail` call.
- Render failure returns `kind: "render"` before any `sendEmail` call.
- `MailerSendApiError` and `MailerSendRateLimitError` map to `kind: "provider"`, preserving cause and edition id.
- Success resolves `void`.

Sink write contract:

```ts
// apps/ingest/src/transform/newsletter/sink.ts
export function createNewsletterSink(
  db: FirebaseFirestore.Firestore,
  notifier: DraftApprovalNotifierService,
): PipelineSink;
```

Per output edition in the current run:

1. Run the existing transaction. Read the edition document first. If absent, write the existing draft fields (`createdAt`, `generatedAt`, `id`, `intro`, `sections`, `status: "draft"`) and creator appearance rows; leave `approvalNotifiedAt` absent. If present, write nothing.
2. Capture the stored document's `status` and `approvalNotifiedAt` state from the transaction read or newly written values.
3. Pending means stored `status === "draft"` and `approvalNotifiedAt` is absent. Old editions outside this run's output list are never considered.
4. If pending, call `notifier.notifyDraftReady(edition)`.
5. On send success, write `approvalNotifiedAt` as an ISO timestamp to `newsletter_editions/{id}`. Marker write failures map to `SinkWriteError` with collection `newsletter_editions` and the edition id in the message.
6. `SinkResult.documentsWritten` continues to count only newly created editions.

`PipelineSink.write` and the transform runner error unions include `DraftApprovalNotificationError`; the transform handler's existing failure path returns HTTP 500, which is what arms Cloud Scheduler retries.

Infra env values on `pokedojo-ingest`:

| Env name | Source |
| --- | --- |
| `MAILERSEND_API_KEY` | new Pulumi secret `mailerSendApiKey` |
| `MAILERSEND_FROM_EMAIL` | new Pulumi secret `mailerSendFromEmail` |
| `NEWSLETTER_APPROVAL_EMAIL` | existing Pulumi secret `alertEmail` |

## Test cases

1. **Schema accepts `approvalNotifiedAt`.** Decoding a valid `NewsletterEditionDoc` with `approvalNotifiedAt: "2026-12-24T14:05:00.000Z"` succeeds and preserves the value. Fails before implementation because the field is stripped/absent.
2. **Schema rejects malformed `approvalNotifiedAt`.** Values such as `"2026-12-24"`, `"not-a-date"`, `"2026-12-24T14:05:00"`, and impossible dates fail decode. Fails before implementation because the field is not validated or rejected.
3. **Draft Ready render contains the minimal facts.** Rendering with edition `2026-12-25`, 2 sections, 5 stories produces a subject naming `2026-12-25`, HTML and text containing `Edition: 2026-12-25`, `Sections: 2`, `Stories: 5`, `pnpm ops newsletter publish 2026-12-25`, and the unpublished note, with no story headlines, source URLs, or archive link. Fails before implementation because the renderer does not exist.
4. **Notifier sends one email.** With fake `MailerSendClient`, valid config, and recipient, `notifyDraftReady` calls `sendEmail` exactly once with `to: [{ email: recipient }]`, the subject, HTML, and text. Fails before implementation.
5. **Notifier config guard.** Each of missing/blank `apiKey`, `fromEmail`, or `recipientEmail` fails with `DraftApprovalNotificationError` `kind: "config"`, and the fake client records zero calls. Fails before implementation.
6. **Notifier render guard.** Render failure fails with `kind: "render"` and zero provider calls. Fails before implementation.
7. **Notifier provider failure.** Fake `MailerSendClient.sendEmail` failing with `MailerSendApiError` or `MailerSendRateLimitError` surfaces `DraftApprovalNotificationError` `kind: "provider"` with the edition id and cause. Fails before implementation.
8. **New draft is written and notified once.** Sink write for a new edition stores the draft with `status: "draft"`, no `approvalNotifiedAt` in the creation write, calls the notifier once with that edition, then sets `approvalNotifiedAt` to an ISO timestamp on the stored document. `documentsWritten` is 1. Fails before implementation because no notifier is called and no marker is written.
9. **Existing unnotified draft is re-attempted without rewriting.** With an existing `draft` document without `approvalNotifiedAt`, sink write sends one notification, sets `approvalNotifiedAt`, leaves the existing doc's `intro`, `generatedAt`, and creator appearances untouched, and reports `documentsWritten: 0`. Fails before implementation.
10. **Existing notified draft is skipped.** With an existing `draft` document that already has `approvalNotifiedAt`, sink write makes zero notifier calls, does not change the marker, and reports `documentsWritten: 0`. Fails before implementation because no notification gate exists.
11. **Non-draft editions are skipped.** Existing editions with `status` `approved`, `sending`, or `sent` and no `approvalNotifiedAt` produce zero notifier calls and no marker write. Fails before implementation.
12. **Notification failure preserves the draft and fails typed.** When the fake notifier fails for a new draft, sink write fails with `DraftApprovalNotificationError`, the draft remains stored with `status: "draft"` and no `approvalNotifiedAt`, and the transaction's creator appearances remain. Fails before implementation.
13. **Marker write failure fails the run.** When the notifier succeeds but the marker update rejects, sink write fails with `SinkWriteError` carrying the collection and edition id, and the stored document has no `approvalNotifiedAt`. Fails before implementation.
14. **Mixed batch notifies only pending editions.** Batch with an already notified draft, an unnotified existing draft, and one new draft makes exactly two notifier calls (existing pending and new), writes only the new document (`documentsWritten: 1`), and sets the marker on both notified editions. Fails before implementation.
15. **Retry recovery sends once after failure.** First sink write with a failing notifier fails and stores the draft with no marker. A second sink write for the same edition with a succeeding notifier sends exactly one email, sets `approvalNotifiedAt`, leaves draft content and appearances untouched, and reports `documentsWritten: 0`. Fails before implementation.
16. **Old drafts outside the run are untouched.** An existing historical `draft` without `approvalNotifiedAt` that is not in the current run's outputs receives no notifier call and no marker. Fails before implementation if implementing a broad pending sweep.
17. **Transform handler wiring exposes notification errors as 500.** An ingest transform test or unit check confirms the newsletter pipeline is constructed with a notifier and a notification failure produces HTTP 500 through the handler's failure path so Cloud Scheduler retries. Fails before implementation if the notifier is not threaded or the error is swallowed.
18. **Infra env regression.** Reading `infra/ingest.ts` in a test asserts `MAILERSEND_API_KEY`, `MAILERSEND_FROM_EMAIL`, and `NEWSLETTER_APPROVAL_EMAIL` appear as ingest service env entries, the approval env references the `alertEmail` secret, and the newsletter schedule stays `0 14 * * 4` with `Etc/UTC`. Fails before implementation.
19. **Package boundary check.** `apps/ingest/package.json` lists `@pokedojo/email`, while `apps/web/package.json` still does not and `infra/web.ts` still has no MailerSend env. Fails before implementation for the ingest dependency.
20. **Docs current.** `docs/INDEX.md` describes the Draft Ready email and links `docs/specs/2026-12-23-newsletter-approval-notification.md`. Verified by inspection or grep assertion. Fails before implementation.

## Verification commands

- `pnpm --filter @pokedojo/db test -- src/newsletter-schema.test.ts` expects all schema tests passing.
- `pnpm --filter @pokedojo/email test` expects new template and render tests passing beside existing edition email tests.
- `pnpm --filter @pokedojo/ingest test -- src/transform/newsletter/__tests__/sink.test.ts src/transform/newsletter/__tests__/notify.test.ts` expects new sink and notifier tests passing.
- `pnpm lint` expects zero errors.
- `pnpm typecheck` expects zero errors, including the widened sink/runner error unions.
- `pnpm test` expects all workspace tests passing.
- `cd infra && pulumi preview --stack dev` expects only the three new env entries on `pokedojo-ingest`, secret values sourced from `mailerSendApiKey`, `mailerSendFromEmail`, and `alertEmail`, and no scheduler diff.
- `git diff --name-only origin/main` review to confirm `apps/web` has no new email dependency and `infra/web.ts` has no MailerSend secret.

## Docs and generated updates

- `docs/INDEX.md`: Newsletter and Newsletter signup rows mention the Draft Ready approval email for scheduled drafts; Technical Specs adds this spec.
- `docs/plans/2026-12-23-newsletter-approval-notification.md` and this spec remain the durable record. No `CONTEXT.md`, ADR, or generated schema artifacts change.

## Rollback and stop points

- Revert the ingest, email, and db schema commits to remove notification behavior. The optional `approvalNotifiedAt` field is ignored by old readers and needs no cleanup.
- Revert the Pulumi env additions to stop production sends. If code remains deployed without env values, notification attempts fail with config errors and scheduler retries; that is visible but harmless to draft writes.
- Stop and return to planning if the notifier error cannot be added to `PipelineSink`/`TransformerRunner` without forcing unrelated pipeline changes, if `apps/ingest` gaining `@pokedojo/email` creates a dependency cycle, or if Pulumi preview shows unrelated resource diffs.

## Open gaps

None.
