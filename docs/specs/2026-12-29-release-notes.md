---
title: Release notes for user-facing changes
status: active
date: 2026-12-29
---

# Release notes for user-facing changes

## Source

- Request: direct conversation, 2026-12-29. No GitHub issue.
- Approved design: chat, 2026-12-29.
- Glossary and ADRs: existing `CONTEXT.md` product surfaces and public terminology only; no new term or ADR.

## Change summary

Draft release notes for notable player-facing changes from the commits since the previous tag using a light model (`gemini-2.5-flash` through the existing `VertexAiService`), store the draft in Firestore, publish it after human review, and show all published entries on a single `/release-notes` page.

Internal changes (ingest, infrastructure, Firestore schemas, refactors, docs, tests, CI) never reach the page. They are filtered before the model sees them and again by the model prompt. A release with no user-facing changes produces no draft and no page entry. There is no page per change and no automatic generation in `release.yml`.

## Behavior

### Drafting command

`pnpm ops release-notes draft <tag>` (run locally when cutting a release tag):

1. Resolve the previous tag with `git describe --tags --abbrev=0 <tag>^`. Fail with an explicit error if `<tag>` or the previous tag does not resolve.
2. Read commits in `<previous>..<tag>` (no merges) with SHA, subject, body, and changed file paths via `git log --no-merges --format=%x1e%H%x1f%s%x1f%b --name-only <from>..<to>`.
3. Pre-filter before any model call. Drop commits whose conventional type is `docs`, `test`, `ci`, `chore`, or `refactor`, and commits whose changed files are all under `docs/`, `.github/`, `infra/`, `scripts/`, `vendor/`, `.scratch/`, or are test files (`*.test.*`, `*.spec.*`). If nothing remains, print `No user-facing changes since <from>.` and exit 0 without calling the model or writing a document.
4. Send the remaining commits (subject, changed paths, and body only when it is not a branch commit list) to `VertexAiService.generateJson` with model `gemini-2.5-flash`. A body is treated as a branch commit list when every non-empty line starts with `* `, and is omitted in that case. Prompt rules:
   - Include only changes a player can notice. Omit internal, tooling, content-authoring, test, and maintenance changes.
   - Write in plain player language from the player's side (`Deck Builder now...`, not `feat(workshop):...`).
   - Use public product names (Academy, Articles, Newsletter, Toolbelt, Workshop, Deck Check, Card Search, Meta Dashboard, Deck Builder, Dojo, Gym, Katas). Never mention file paths, routes, collections, services, libraries, or engineering terms.
   - One short sentence per note. Do not invent details that are not in the commit data.
   - Return an empty list when nothing is notable.
5. Validate the response with `@effect/schema` as `{ notes: readonly string[] }`, trim entries, and drop empty strings. A decode failure is an explicit error and writes nothing.
6. If `notes` is empty after validation, print `No user-facing changes since <from>.` and exit 0 without writing a document.
7. Save the draft through `ReleaseNotesQueries.saveDraft` and print the saved notes to stdout for review.

Rerunning `draft` for the same tag overwrites an existing draft (new `generatedAt`, refreshed `notes` and `range`). If the version is already `published`, fail with `ReleaseNoteAlreadyPublishedError` and leave it untouched.

### Other subcommands

- `pnpm ops release-notes list`: table with TAG, STATUS, GENERATED, PUBLISHED, NOTES count (mirrors `pnpm ops newsletter list`).
- `pnpm ops release-notes show <tag>`: print the saved notes as bullet lines. Fail with `ReleaseNoteNotFoundError` when absent.
- `pnpm ops release-notes publish <tag>`: set `status: "published"` and `publishedAt` to the current ISO date-time. Fail with `ReleaseNoteNotFoundError` when absent and `ReleaseNotePublishConflictError` when already published. Print the tag and `publishedAt`.

### Storage

Firestore collection `release_notes`. Document ID is the release tag (`v0.19.3`), matching the tag stored in the `id` field.

```ts
// packages/db/src/release-notes-schema.ts
export const ReleaseNoteStatusSchema = S.Literal("draft", "published");

export const ReleaseNoteRangeSchema = S.Struct({
  from: S.String,
  to: S.String,
});

export const ReleaseNoteDocSchema = S.Struct({
  generatedAt: ReleaseNoteDateSchema,
  id: S.String,
  notes: S.Array(S.String),
  publishedAt: S.optional(ReleaseNoteDateSchema),
  range: ReleaseNoteRangeSchema,
  status: ReleaseNoteStatusSchema,
});

export type ReleaseNoteDoc = S.Schema.Type<typeof ReleaseNoteDocSchema>;
```

`ReleaseNoteDateSchema` uses the same ISO 8601 date-time validation as the newsletter schema. The existing validator (`isValidNewsletterIsoDateTime` and its pattern) moves to `packages/db/src/iso-date-time.ts`; `newsletter-schema.ts` imports it and keeps `isValidNewsletterIsoDateTime` and `NewsletterPublishedAtSchema` exports unchanged.

Query service (`packages/db/src/queries/release-notes.ts`):

```ts
export class ReleaseNoteNotFoundError extends Data.TaggedError("ReleaseNoteNotFoundError")<{
  readonly tag: string;
}> {}

export class ReleaseNoteAlreadyPublishedError extends Data.TaggedError("ReleaseNoteAlreadyPublishedError")<{
  readonly tag: string;
}> {}

export class ReleaseNotePublishConflictError extends Data.TaggedError("ReleaseNotePublishConflictError")<{
  readonly tag: string;
  readonly message: string;
}> {}

export type ReleaseNotesReadError =
  | ReleaseNoteNotFoundError
  | FirestoreDecodeError
  | FirestoreConnectionError
  | FirestorePermissionError
  | FirestoreUnknownError;

export type ReleaseNotesListError =
  | FirestoreConnectionError
  | FirestorePermissionError
  | FirestoreUnknownError;

export type ReleaseNotesWriteError =
  | ReleaseNoteAlreadyPublishedError
  | ReleaseNotesListError;

export type ReleaseNotesPublishError =
  | ReleaseNoteNotFoundError
  | ReleaseNotePublishConflictError
  | FirestoreDecodeError
  | ReleaseNotesListError;

export interface ReleaseNotesQueries {
  readonly getNote: (tag: string) => Effect.Effect<ReleaseNoteDoc, ReleaseNotesReadError>;
  readonly listNotes: () => Effect.Effect<readonly ReleaseNoteDoc[], ReleaseNotesListError>;
  readonly saveDraft: (doc: ReleaseNoteDoc) => Effect.Effect<void, ReleaseNotesWriteError>;
  readonly publishNote: (
    tag: string,
    publishedAt: string,
  ) => Effect.Effect<void, ReleaseNotesPublishError>;
}
```

- `getNote`, `listNotes`, and error mapping follow `NewsletterQueries` and `decodeFirestoreDocOrFail` / `decodeFirestoreDocs`. `listNotes` orders by `generatedAt` descending and limits to 50.
- `saveDraft` runs a transaction: if the document exists with `status: "published"`, fail with `ReleaseNoteAlreadyPublishedError`; otherwise write the full document with `status: "draft"` and no `publishedAt`.
- `publishNote` runs a transaction: missing document fails with `ReleaseNoteNotFoundError`; already published fails with `ReleaseNotePublishConflictError`; otherwise set `status: "published"` and `publishedAt`.

### Site page

Route `/release-notes` in `apps/web/app/routes/release-notes.tsx`:

- Loader calls `listNotes` through `ReleaseNotesQueriesLive`, the same way `newsletter._index.tsx` uses `NewsletterQueriesLive`. Visible entries are `status: "published"`, plus drafts when `isDevContext(request)` is true (drafts show a `Draft` badge). Published entries sort by `publishedAt` descending, then `generatedAt` descending.
- Renders `H1` "Release notes", a short intro `P`, and one entry per note: `H2` tag, formatted date (`publishedAt`, or `generatedAt` for a dev draft), and a bullet list of `notes`. Zero visible entries render `EmptyState`. Composed only from `@pokedojo/ui` primitives and semantic tokens.
- `meta()` uses `buildMeta` with title "Release notes", description "What's new in PokeDojo: notable updates to the Academy, Articles, Newsletter, Toolbelt, and Dojo.", and `${SITE_URL}/release-notes`.
- Response uses the newsletter cache header (`public, max-age=60, s-maxage=300`), maps `FirestoreConnectionError` to 503 via `runLoader`, and exports a `RouteErrorBoundary`.
- Footer link "Release notes" beside `PrivacyLink` in `apps/web/app/root.tsx`. Not added to the main nav or mobile menu.
- `SITE_ROUTES` gains `/release-notes` with `llms` metadata (`label: "Release notes"`, `section: "content"`) and `sitemapPriority: 0.5`. It has no feature flag.

## Code touchpoints

- `packages/db/src/iso-date-time.ts`: new shared ISO date-time validator moved from `newsletter-schema.ts`.
- `packages/db/src/newsletter-schema.ts`: import the shared validator; keep existing exports and behavior unchanged. Existing newsletter schema tests must pass untouched.
- `packages/db/src/release-notes-schema.ts` and `release-notes-schema.test.ts`: new schema and valid/malformed decode tests.
- `packages/db/src/queries/release-notes.ts` and `release-notes.test.ts`: new service tag, error classes, and interface; test error `toString` and tagged shapes.
- `packages/db/src/queries/release-notes-firestore.ts` and `release-notes-firestore.test.ts`: live implementation with transaction tests for save, overwrite draft, refuse published overwrite, publish, publish missing, publish conflict.
- `packages/db/src/index.ts`: export `ReleaseNoteDoc`, `ReleaseNoteDocSchema`, `ReleaseNotesQueries`, `ReleaseNotesQueriesLive`, and the error classes.
- `scripts/lib/release-notes.ts` and `release-notes.test.ts`: pure helpers for parsing `git log` output, pre-filtering commits, building the model prompt, and decoding the `{ notes }` response. The git read wraps `git log` in an Effect with an explicit error (no blanket `try/catch`).
- `scripts/commands/release-notes.ts` and `release-notes.test.ts`: `draft`, `list`, `show`, `publish` subcommands. Model and git calls are injected/mocked in tests. Register `releaseNotesCommand` in `scripts/cli.ts`.
- `apps/web/app/routes/release-notes.tsx`: the single page.
- `apps/web/app/features/release-notes/release-notes-route.test.tsx`: renders published entries newest first, empty state, dev draft badge, meta.
- `apps/web/app/root.tsx` and `root.test.tsx`: footer link.
- `apps/web/app/lib/site-routes.ts` and `site-routes.test.ts`: `/release-notes` entry.
- `docs/INDEX.md`: add the spec row. `CONTEXT.md` unchanged.

## Constraints

- Effect-TS only for side effects and pipelines with explicit error types. `@effect/schema` for the model response and Firestore documents; no type assertions.
- No `new BigQuery()` and no BigQuery access; this feature only touches git output, Vertex AI, and Firestore.
- UI uses `@pokedojo/ui` primitives and semantic tokens only.
- The model never sees full diffs, only subjects, bodies, and changed paths. No live model calls in tests.

## Out of scope

- Automatic draft generation on tag push or in `release.yml`.
- GitHub Releases, newsletter integration, or per-release pages.
- Editing notes in the web UI. Edits happen by rerunning `draft` or correcting the draft before `publish` (a manual Firestore edit is acceptable for an exceptional fix).
- Backfilling release notes for tags before this change.

## Verification

- `pnpm test` (targeted package/script/web tests, then full workspace), `pnpm typecheck`, `pnpm lint`.
- Manual: run `pnpm ops release-notes draft v<tag>` against a real tag with local Vertex ADC, review with `show`, publish with `publish`, confirm `/release-notes` lists the entry and `/sitemap.xml` includes it, and confirm a tag whose commits are all internal produces no draft.
