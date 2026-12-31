# Release Notes for User-Facing Changes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draft player-facing release notes from git commits with a light model, store drafts in Firestore, publish after human review, and list published entries on `/release-notes`.

**Architecture:** A Firestore-backed `ReleaseNotesQueries` service in `packages/db` stores one document per tag. A `pnpm ops release-notes` command reads the git range, pre-filters internal commits, asks `VertexAiService` (`gemini-2.5-flash`) for notes, and saves a draft. The web app reads published notes through the same service and renders one page.

**Tech Stack:** Effect 3.21.2, `@effect/schema`, Firestore (`@google-cloud/firestore`), Vertex AI via `VertexAiService`, `@effect/cli`, React Router 8, `@pokedojo/ui`, Vitest.

**Spec:** `docs/specs/2026-12-29-release-notes.md`

## Global Constraints

- Effect-TS only for side effects and pipelines with explicit error types. `@effect/schema` for the model response and Firestore documents. No type assertions.
- No `new BigQuery()` and no BigQuery access. This feature touches git output, Vertex AI, and Firestore only.
- UI uses `@pokedojo/ui` primitives and semantic tokens only.
- The model sees only commit subjects, cleaned bodies, and changed paths. No full diffs. No live model calls in tests.
- Public product names only in generated notes: Academy, Articles, Newsletter, Toolbelt, Workshop, Deck Check, Card Search, Meta Dashboard, Deck Builder, Dojo, Gym, Katas.
- Commits use conventional format, lowercase type and scope, no trailing period.

## Review Focus

1. **Tag with no previous tag** (first release tag): `resolvePreviousTag` fails with `ReleaseNotesGitError` instead of reading all history.
2. **Commit body containing blank lines or path-like lines**: the `\x1f` terminator keeps body and file paths separate; a body that is a branch commit list (`* ` lines) is omitted from the prompt.
3. **Model returns invalid JSON or whitespace-only notes**: decode failure raises `ReleaseNotesModelError` and writes nothing; empty or whitespace entries are dropped and an empty list produces no draft.
4. **Draft/publish races**: `saveDraft` refuses to overwrite a published document inside the transaction; `publishNote` fails with a conflict if already published.
5. **Published entry missing `publishedAt` or malformed dates**: `listNotes` drops malformed docs via `decodeFirestoreDocs`; the page sorts by `publishedAt ?? generatedAt` and renders drafts only in dev context.

---

### Task 1: Shared ISO date-time validator and release note schema

**Files:**
- Create: `packages/db/src/iso-date-time.ts`
- Modify: `packages/db/src/newsletter-schema.ts`
- Create: `packages/db/src/release-notes-schema.ts`
- Create: `packages/db/src/release-notes-schema.test.ts`
- Modify: `packages/db/src/index.ts`

**Interfaces:**
- Produces: `isValidIsoDateTime(value: string): boolean`, `IsoDateTimeSchema`, `ReleaseNoteStatusSchema`, `ReleaseNoteRangeSchema`, `ReleaseNoteDateSchema`, `ReleaseNoteDocSchema`, `ReleaseNoteDoc`.

- [ ] **Step 1: Write the failing schema test**

`packages/db/src/release-notes-schema.test.ts`:

```ts
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { ReleaseNoteDocSchema } from "./release-notes-schema.js";

const base = {
  generatedAt: "2026-12-29T12:00:00.000Z",
  id: "v0.19.3",
  notes: ["Deck Builder now checks your list against the current format."],
  range: { from: "v0.19.2", to: "v0.19.3" },
  status: "draft",
};

describe("ReleaseNoteDocSchema", () => {
  it("decodes a draft without publishedAt", async () => {
    const result = await Effect.runPromise(Schema.decodeUnknown(ReleaseNoteDocSchema)(base));
    expect(result.id).toBe("v0.19.3");
    expect(result.publishedAt).toBeUndefined();
  });

  it("decodes a published note with publishedAt", async () => {
    const result = await Effect.runPromise(
      Schema.decodeUnknown(ReleaseNoteDocSchema)({ ...base, publishedAt: "2026-12-29T13:00:00.000Z", status: "published" }),
    );
    expect(result.status).toBe("published");
  });

  it("rejects malformed dates and unknown status", async () => {
    for (const bad of [{ ...base, generatedAt: "2026-12-29" }, { ...base, publishedAt: "not-a-date" }, { ...base, status: "sent" }]) {
      const exit = await Effect.runPromiseExit(Schema.decodeUnknown(ReleaseNoteDocSchema)(bad));
      expect(exit._tag).toBe("Failure");
    }
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter @pokedojo/db test release-notes-schema`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the validator and schemas**

`packages/db/src/iso-date-time.ts`: move the `ISO_DATE_TIME_PATTERN` and validation logic from `packages/db/src/newsletter-schema.ts` (lines 27-56) and export:

```ts
export function isValidIsoDateTime(value: string): boolean
export const IsoDateTimeSchema: Schema.Schema<string> // S.String.pipe(S.filter(isValidIsoDateTime))
```

`packages/db/src/newsletter-schema.ts`: import `isValidIsoDateTime` and `IsoDateTimeSchema`; keep the existing exports unchanged:

```ts
export const isValidNewsletterIsoDateTime = isValidIsoDateTime;
export const NewsletterPublishedAtSchema = IsoDateTimeSchema;
```

`packages/db/src/release-notes-schema.ts`:

```ts
import * as S from "effect/Schema";
import { IsoDateTimeSchema } from "./iso-date-time.js";

export const ReleaseNoteStatusSchema = S.Literal("draft", "published");
export const ReleaseNoteRangeSchema = S.Struct({ from: S.String, to: S.String });
export const ReleaseNoteDateSchema = IsoDateTimeSchema;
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

Export `ReleaseNoteDateSchema`, `ReleaseNoteDocSchema`, `ReleaseNoteStatusSchema`, `ReleaseNoteRangeSchema`, and type `ReleaseNoteDoc` from `packages/db/src/index.ts`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @pokedojo/db test release-notes-schema newsletter-schema`
Expected: PASS. Existing newsletter schema tests pass untouched.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/iso-date-time.ts packages/db/src/newsletter-schema.ts packages/db/src/release-notes-schema.ts packages/db/src/release-notes-schema.test.ts packages/db/src/index.ts
git commit -m "feat(db): add release note document schema"
```

---

### Task 2: Release notes query service and Firestore live layer

**Files:**
- Create: `packages/db/src/queries/release-notes.ts`
- Create: `packages/db/src/queries/release-notes-firestore.ts`
- Create: `packages/db/src/queries/release-notes.test.ts`
- Create: `packages/db/src/queries/release-notes-firestore.test.ts`
- Modify: `packages/db/src/index.ts`

**Interfaces:**
- Consumes: `ReleaseNoteDoc`, `ReleaseNoteDocSchema` from Task 1; `decodeFirestoreDocOrFail`, `decodeFirestoreDocs`, `classifyFirestoreError`, `FirestoreClient`, `FirestoreClientLive`.
- Produces: `ReleaseNoteNotFoundError`, `ReleaseNoteAlreadyPublishedError`, `ReleaseNotePublishConflictError`, `ReleaseNotesReadError`, `ReleaseNotesListError`, `ReleaseNotesWriteError`, `ReleaseNotesPublishError`, `ReleaseNotesQueries`, `ReleaseNotesQueriesLayer`, `ReleaseNotesQueriesLive`, `makeReleaseNotesQueries(db)`.

- [ ] **Step 1: Write the failing query tests**

`packages/db/src/queries/release-notes.test.ts`: assert `new ReleaseNoteNotFoundError("v0.19.3").toString()` is `ReleaseNoteNotFoundError: release note "v0.19.3" not found`; `new ReleaseNoteAlreadyPublishedError("v0.19.3").toString()` is `Release note "v0.19.3" is already published.`; `ReleaseNotePublishConflictError` keeps its message in `toString()`; all three are `Data.TaggedError` instances with the matching `_tag`.

`packages/db/src/queries/release-notes-firestore.test.ts`: use a minimal mock `FirebaseFirestore.Firestore` like the mock in `packages/db/src/queries/newsletter.test.ts` supporting `collection().doc().get/set/update`, `collection().orderBy().limit().get()`, and `runTransaction` with `transaction.get/set/update`. Cover:

- `getNote` returns the decoded doc (with `id` from doc.id), missing doc fails with `ReleaseNoteNotFoundError`.
- `listNotes` returns decoded docs in order and drops malformed docs (a doc with `notes: "nope"`).
- `saveDraft` writes a new draft with `status: "draft"` and no `publishedAt`; overwriting an existing draft succeeds; overwriting a `published` doc fails with `ReleaseNoteAlreadyPublishedError` and does not write.
- `publishNote` sets `status: "published"` and `publishedAt`; missing doc fails with `ReleaseNoteNotFoundError`; already published fails with `ReleaseNotePublishConflictError`.
- `saveDraft` on a document that becomes published inside the transaction fails with `ReleaseNoteAlreadyPublishedError` and never calls `transaction.set`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @pokedojo/db test release-notes`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the service and live layer**

`packages/db/src/queries/release-notes.ts`: define the error classes with `Data.TaggedError` and `toString()`, the error unions exactly as in the spec, the `ReleaseNotesQueries` interface with `getNote`, `listNotes`, `saveDraft`, `publishNote`, and `export const ReleaseNotesQueries = Context.GenericTag<ReleaseNotesQueries>("@pokedojo/ReleaseNotesQueries");`.

`packages/db/src/queries/release-notes-firestore.ts`: follow `newsletter-firestore.ts` (`makeNewsletterQueries`, `NewsletterQueriesLayer`, `NewsletterQueriesLive`). Collection constant `"release_notes"`.

- `getNote(tag)`: `db.collection(COLLECTION).doc(tag).get()`; missing -> `ReleaseNoteNotFoundError(tag)`; decode with `decodeFirestoreDocOrFail(ReleaseNoteDocSchema)({ collection: COLLECTION, docId: tag, operation: "getNote", raw: { ...doc.data(), id: doc.id } })`.
- `listNotes()`: `orderBy("generatedAt", "desc").limit(50).get()`; decode with `decodeFirestoreDocs(ReleaseNoteDocSchema)` mapping `{ data: { ...doc.data(), id: doc.id }, id: doc.id }`.
- `saveDraft(doc)`: `db.runTransaction` reads `ref = db.collection(COLLECTION).doc(doc.id)`; if `snapshot.exists && snapshot.data()?.status === "published"` return `{ kind: "published" }`; else `transaction.set(ref, { generatedAt: doc.generatedAt, id: doc.id, notes: doc.notes, range: doc.range, status: "draft" })` and return `{ kind: "saved" }`. Map `"published"` to `ReleaseNoteAlreadyPublishedError(doc.id)`.
- `publishNote(tag, publishedAt)`: `db.runTransaction` reads the doc; `!snapshot.exists` -> `{ kind: "missing" }`; `snapshot.data()?.status === "published"` -> `{ kind: "conflict" }`; else `transaction.update(ref, { publishedAt, status: "published" })` -> `{ kind: "published" }`. Map results to `ReleaseNoteNotFoundError`, `ReleaseNotePublishConflictError` with message `Release note "${tag}" is already published.`, or success.
- Wrap every Firestore promise in `Effect.tryPromise` mapping failures with `classifyFirestoreError(operation, err)`; add `Effect.withSpan("db.releaseNotes.<operation>", { attributes: { "db.releaseNotes.id": tag } })` on tag-scoped operations.
- Export `ReleaseNotesQueriesLayer = Layer.effect(ReleaseNotesQueries, ...)` and `ReleaseNotesQueriesLive = ReleaseNotesQueriesLayer.pipe(Layer.provide(FirestoreClientLive))`.

Export the service, errors, error types, `ReleaseNotesQueriesLayer`, and `ReleaseNotesQueriesLive` from `packages/db/src/index.ts`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @pokedojo/db test release-notes`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/queries/release-notes.ts packages/db/src/queries/release-notes-firestore.ts packages/db/src/queries/release-notes.test.ts packages/db/src/queries/release-notes-firestore.test.ts packages/db/src/index.ts
git commit -m "feat(db): add release notes query service"
```

---

### Task 3: Git range reader and pure release-notes helpers

**Files:**
- Create: `scripts/lib/release-notes.ts`
- Create: `scripts/lib/release-notes.test.ts`

**Interfaces:**
- Consumes: `VertexAiService`, `VertexAiError`, `VertexParseError` from `@pokedojo/db`.
- Produces:
  - `ReleaseCommit = { sha: string; subject: string; body: string; files: readonly string[] }`
  - `ReleaseNotesGitError`, `ReleaseNotesModelError` tagged errors
  - `ReleaseNotesGit` service tag with `resolvePreviousTag(tag)` and `readCommitRange(from, to)`
  - `makeReleaseNotesGit(cwd?: string): ReleaseNotesGitService`, `ReleaseNotesGitLive`
  - `parseGitLogOutput(output: string): readonly ReleaseCommit[]`
  - `stripBranchCommitList(body: string): null | string`
  - `filterUserFacingCommits(commits: readonly ReleaseCommit[]): readonly ReleaseCommit[]`
  - `buildReleaseNotesPrompt(range: { from: string; to: string }, commits: readonly ReleaseCommit[]): { systemPrompt: string; prompt: string }`
  - `ReleaseNotesModelResponseSchema`, `decodeModelNotes(raw: unknown): Effect.Effect<readonly string[], ReleaseNotesModelError>`
  - `generateReleaseNotes(range, commits): Effect.Effect<readonly string[], VertexAiError | VertexParseError | ReleaseNotesModelError, VertexAiService>`

- [ ] **Step 1: Write the failing helper tests**

`scripts/lib/release-notes.test.ts` covers:

```ts
const RECORD = (sha: string, subject: string, body: string, files: string[]) =>
  `\x1e${sha}\x1f${subject}\x1f${body}\x1f\n${files.join("\n")}\n`;
```

- `parseGitLogOutput` parses two records; a body with blank lines and path-like text stays in `body`, and `files` holds only paths.
- `stripBranchCommitList("* docs(x): a\n* feat(web): b")` returns `null`; `stripBranchCommitList("Adds a thing.\n\nAlso fixes a bug.")` returns the trimmed text; blank body returns `null`.
- `filterUserFacingCommits` drops `docs`, `test`, `ci`, `chore`, `refactor` subjects; drops commits whose files are all under `docs/`, `.github/`, `infra/`, `scripts/`, `vendor/`, `.scratch/` or are `*.test.*` / `*.spec.*`; keeps `feat(web): add footer privacy notice` touching `apps/web/app/root.tsx`; keeps a commit touching a route plus a test file.
- `buildReleaseNotesPrompt` includes the range, each subject, and `files:` line; omits a branch-list body; system prompt contains the public product names and the empty-list rule.
- `decodeModelNotes` trims entries, drops empty strings, succeeds with `[]`; invalid shape `{ notes: [1] }` and non-object input fail with `ReleaseNotesModelError`.
- `makeReleaseNotesGit` tests in a temp git repo (`mkdtempSync`, `git init -q`, two commits tagged `v0.1.0` and `v0.2.0` using `-c user.email=test@example.com -c user.name=Test`): `resolvePreviousTag("v0.2.0")` returns `"v0.1.0"`; `resolvePreviousTag("v0.1.0")` fails with `ReleaseNotesGitError` naming the tag; `resolvePreviousTag("v9.9.9")` fails; `readCommitRange("v0.1.0", "v0.2.0")` returns the second commit with its subject and changed files.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @pokedojo/scripts test release-notes`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the helpers and git service**

`parseGitLogOutput`: split on `\x1e`, ignore empty records, split each record on `\x1f` into `[sha, subject, body, filesPart]`; `files = filesPart.split("\n").map((line) => line.trim()).filter((line) => line.length > 0)`. The git format that produces this is `--format=%x1e%H%x1f%s%x1f%b%x1f` with `--name-only`.

`makeReleaseNotesGit(cwd = process.cwd())`: wrap `execFile("git", args, { cwd, maxBuffer: 10 * 1024 * 1024 }, ...)` in `Effect.tryPromise` mapping failures to `ReleaseNotesGitError`. `resolvePreviousTag(tag)`: first `git rev-parse --verify --quiet refs/tags/<tag>^{commit}` (failure message `Unknown release tag "${tag}"`), then `git describe --tags --abbrev=0 <tag>^` (failure message `No previous tag before "${tag}"`). `readCommitRange(from, to)`: `git log --no-merges --format=%x1e%H%x1f%s%x1f%b%x1f --name-only <from>..<to>`, parse with `parseGitLogOutput`. `ReleaseNotesGitLive = Layer.succeed(ReleaseNotesGit, makeReleaseNotesGit())`.

`filterUserFacingCommits`: drop when subject matches `/^([a-z]+)(?:\([^)]*\))?!?:/` and type is one of `docs`, `test`, `ci`, `chore`, `refactor`; drop when `files.length === 0` or every file is internal (`docs/`, `.github/`, `infra/`, `scripts/`, `vendor/`, `.scratch/` prefix) or matches `/\.(test|spec)\.[^/]+$/`.

`buildReleaseNotesPrompt`: system prompt:

```
You write release notes for PokeDojo, a competitive Pokémon TCG training site.
You receive commit metadata from one release: conventional commit subject, changed file paths, and sometimes a body.
Return JSON: {"notes": string[]}.

Rules:
- Include only changes a player can notice.
- Omit internal, tooling, content-authoring, test, and maintenance changes.
- Write from the player's side in plain language: "Deck Builder now..." not "feat(workshop):...".
- Use public product names: Academy, Articles, Newsletter, Toolbelt, Workshop, Deck Check, Card Search, Meta Dashboard, Deck Builder, Dojo, Gym, Katas.
- Never mention file paths, routes, collections, services, libraries, or engineering terms.
- One short sentence per note.
- Do not invent details that are not in the commit data.
- Return {"notes": []} when nothing is notable.
```

User prompt: `Release range: <from>..<to>` then one block per commit with `- <sha.slice(0, 7)> <subject>`, `  files: <files.join(", ")>`, and `  body: <stripBranchCommitList(body)>` only when non-null.

`generateReleaseNotes`: build prompt, call `vertex.generateJson({ model: "gemini-2.5-flash", prompt, systemPrompt })`, then `decodeModelNotes`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @pokedojo/scripts test release-notes`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/lib/release-notes.ts scripts/lib/release-notes.test.ts
git commit -m "feat(scripts): add release notes git range and prompt helpers"
```

---

### Task 4: `pnpm ops release-notes` command

**Files:**
- Create: `scripts/commands/release-notes.ts`
- Create: `scripts/commands/release-notes.test.ts`
- Modify: `scripts/cli.ts`

**Interfaces:**
- Consumes: Task 2 `ReleaseNotesQueries`, `ReleaseNotesQueriesLive`; Task 3 `ReleaseNotesGit`, `ReleaseNotesGitLive`, `filterUserFacingCommits`, `generateReleaseNotes`; `VertexAiLive`, `VertexAiService`, `ReleaseNoteDoc`.
- Produces: `draftReleaseNotes(tag, now?)`, `formatReleaseNoteList(notes)`, `formatReleaseNoteBullets(notes)`, `publishReleaseNote(tag, now?)` with signature `Effect.Effect<{ tag: string; publishedAt: string }, ReleaseNotesPublishError, ReleaseNotesQueries>`, and `releaseNotesCommand`.

- [ ] **Step 1: Write the failing command tests**

`scripts/commands/release-notes.test.ts` with fake `ReleaseNotesQueries`, `ReleaseNotesGit`, and `VertexAiService` layers:

- `draftReleaseNotes("v0.19.3", fixedNow)` with one user-facing commit and model returning `{ notes: ["Deck Builder now saves your list."] }` saves a draft with `id: "v0.19.3"`, `range: { from: "v0.19.2", to: "v0.19.3" }`, `generatedAt: fixedNow.toISOString()`, `status: "draft"`, and returns `{ kind: "draft", doc }`.
- With only internal commits, returns `{ kind: "empty", from: "v0.19.2" }` without calling the model or `saveDraft`.
- With a model returning `{ notes: [] }`, returns `{ kind: "empty", from: "v0.19.2" }` without calling `saveDraft`.
- With `saveDraft` failing `ReleaseNoteAlreadyPublishedError`, the error propagates.
- `formatReleaseNoteList` returns a header with `TAG STATUS GENERATED PUBLISHED NOTES` and a row containing tag, status, generated date, published date or `-`, and bullet count.
- `formatReleaseNoteBullets(["A", "B"])` returns `- A\n- B`.
- `publishReleaseNote("v0.19.3", fixedNow)` calls `publishNote("v0.19.3", fixedNow.toISOString())` and returns `{ tag: "v0.19.3", publishedAt: fixedNow.toISOString() }`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @pokedojo/scripts test commands/release-notes`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the command and register it**

`scripts/commands/release-notes.ts`:

```ts
export type DraftReleaseNotesResult =
  | { readonly kind: "empty"; readonly from: string }
  | { readonly kind: "draft"; readonly doc: ReleaseNoteDoc };

export function draftReleaseNotes(
  tag: string,
  now: Date = new Date(),
): Effect.Effect<
  DraftReleaseNotesResult,
  ReleaseNotesGitError | VertexAiError | VertexParseError | ReleaseNotesModelError | ReleaseNotesWriteError,
  ReleaseNotesQueries | ReleaseNotesGit | VertexAiService
>
```

`draftReleaseNotes` flow: `resolvePreviousTag(tag)` -> `readCommitRange(from, tag)` -> `filterUserFacingCommits` -> if empty return `{ kind: "empty", from }` -> `generateReleaseNotes({ from, to: tag }, filtered)` -> if empty return `{ kind: "empty", from }` -> build doc and `saveDraft(doc)` -> return `{ kind: "draft", doc }`.

CLI subcommands:
- `draft <tag>`: run `draftReleaseNotes(tag)` with `ReleaseNotesQueriesLive`, `ReleaseNotesGitLive`, `VertexAiLive`; print `No user-facing changes since <from>.` on empty, otherwise print `Saved draft release note <id>:` followed by `formatReleaseNoteBullets(doc.notes)`.
- `list`: `queries.listNotes()` then `formatReleaseNoteList(notes)`.
- `show <tag>`: `queries.getNote(tag)` then `formatReleaseNoteBullets(note.notes)`.
- `publish <tag>`: `publishReleaseNote(tag)` then `Published release note <tag> at <publishedAt>`.
- All handlers use `Effect.catchAll(handleError(...))` like `scripts/commands/newsletter.ts` (writes to stderr and sets `process.exitCode = 1`).

Register `releaseNotesCommand` in `scripts/cli.ts` alongside `newsletterCommand`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @pokedojo/scripts test release-notes`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/commands/release-notes.ts scripts/commands/release-notes.test.ts scripts/cli.ts
git commit -m "feat(scripts): add ops release-notes command"
```

---

### Task 5: Release notes page, footer link, site routes, docs index

**Files:**
- Create: `apps/web/app/features/release-notes/notes.ts`
- Create: `apps/web/app/features/release-notes/notes.test.ts`
- Create: `apps/web/app/routes/release-notes.tsx`
- Create: `apps/web/app/features/release-notes/release-notes-route.test.tsx`
- Modify: `apps/web/app/root.tsx`
- Modify: `apps/web/app/root.test.tsx`
- Modify: `apps/web/app/lib/site-routes.ts`
- Modify: `apps/web/app/lib/site-routes.test.ts`
- Modify: `docs/INDEX.md`

**Interfaces:**
- Consumes: `ReleaseNoteDoc`, `ReleaseNotesQueries`, `ReleaseNotesQueriesLive` from `@pokedojo/db`; `runLoader`; `isDevContext`; `buildMeta`, `SITE_URL`; UI primitives `H1`, `H2`, `P`, `Badge`, `EmptyState`, `Panel`.
- Produces: `selectVisibleReleaseNotes(notes, isPreview)`, `formatReleaseNoteDate(iso)`, route module `~/routes/release-notes`, exported `ReleaseNotesLink` from `root.tsx`.

- [ ] **Step 1: Write the failing page and link tests**

`apps/web/app/features/release-notes/notes.test.ts`:

- `selectVisibleReleaseNotes` returns only published notes in prod, includes drafts in preview, sorts by `publishedAt` descending then `generatedAt` descending, and uses `generatedAt` when a published note has no `publishedAt`.
- `formatReleaseNoteDate("2026-12-29T12:00:00.000Z")` returns `December 29, 2026`.

`apps/web/app/features/release-notes/release-notes-route.test.tsx` (mock `@pokedojo/db` like `newsletter-routes.test.tsx` with fake `ReleaseNotesQueriesLive`):

- Loader with prod context returns only published notes and sets `Cache-Control: public, max-age=60, s-maxage=300`; with dev context (`POKEDOJO_ENV=dev`) it includes drafts.
- Render `ReleaseNotesRoute` via `createRoutesStub` with loader data: shows `H1` "Release notes", published tag heading, date, and each note as a list item; draft badge is absent in prod data and present when `isPreview` is true.
- Empty visible list renders `EmptyState` "No release notes yet".
- `meta()` includes title "Release notes" and url `${SITE_URL}/release-notes`.

`apps/web/app/root.test.tsx`: `ReleaseNotesLink` renders a link named "Release notes" with `href="/release-notes"`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter web test release-notes root.test`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the page and wiring**

`apps/web/app/features/release-notes/notes.ts`:

```ts
export function selectVisibleReleaseNotes(
  notes: readonly ReleaseNoteDoc[],
  isPreview: boolean,
): readonly ReleaseNoteDoc[] {
  return [...notes]
    .filter((note) => isPreview || note.status === "published")
    .sort((a, b) => {
      const aDate = a.publishedAt ?? a.generatedAt;
      const bDate = b.publishedAt ?? b.generatedAt;
      return bDate.localeCompare(aDate) || b.generatedAt.localeCompare(a.generatedAt);
    });
}

export function formatReleaseNoteDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
    year: "numeric",
  }).format(new Date(iso));
}
```

`apps/web/app/routes/release-notes.tsx` follows `newsletter._index.tsx`:

- `loader`: `ReleaseNotesQueries.listNotes()` with `ReleaseNotesQueriesLive`; `isPreview = isDevContext(request)`; return `data({ isPreview, notes: selectVisibleReleaseNotes(notes, isPreview) }, { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } })`; `runLoader(..., { errorMap: { FirestoreConnectionError: 503 }, spanName: "loader.release-notes.index" })`.
- `meta()`: `buildMeta({ description: "What's new in PokeDojo: notable updates to the Academy, Articles, Newsletter, Toolbelt, and Dojo.", title: "Release notes", type: "website", url: \`${SITE_URL}/release-notes\` })`.
- Component: container `max-w-3xl`, `H1` "Release notes", intro `P` "Notable updates to PokeDojo, newest first."; if `notes.length === 0` render `EmptyState` with title "No release notes yet" and description "Published release notes will appear here."; otherwise map entries in `Panel` sections with `H2` tag, date (`formatReleaseNoteDate(note.publishedAt ?? note.generatedAt)`), optional `<Badge variant="caution">Draft</Badge>` when `isPreview && note.status === "draft"`, and `<ul className="list-disc space-y-2 pl-6">` of `note.notes`. Export `RouteErrorBoundary` with `backTo={{ href: "/", label: "Back to home" }}`.

`apps/web/app/root.tsx`: add exported `ReleaseNotesLink` (same classes as `PrivacyLink`, `to="/release-notes"`, text "Release notes"); in the footer render `<div className="flex items-center gap-4"><ReleaseNotesLink /><PrivacyLink /></div>`.

`apps/web/app/lib/site-routes.ts`: add after the newsletter entry:

```ts
{
  llms: {
    description: "Notable user-facing updates to PokeDojo",
    label: "Release notes",
    section: "content",
  },
  path: "/release-notes",
  sitemapPriority: 0.5,
},
```

`apps/web/app/lib/site-routes.test.ts`: assert the sitemap paths include `/release-notes` and the llms text includes `Release notes`.

`docs/INDEX.md`: add the Technical Specs row `| [Release notes for user-facing changes](specs/2026-12-29-release-notes.md) | 2026-12-29 | Active | Lab |`.

- [ ] **Step 4: Run targeted tests**

Run: `pnpm --filter web test release-notes root.test site-routes`
Expected: PASS.

- [ ] **Step 5: Run the full verification**

Run: `pnpm test && pnpm typecheck && pnpm lint`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add apps/web/app/features/release-notes apps/web/app/routes/release-notes.tsx apps/web/app/root.tsx apps/web/app/root.test.tsx apps/web/app/lib/site-routes.ts apps/web/app/lib/site-routes.test.ts docs/INDEX.md
git commit -m "feat(web): add release notes page"
```

---

## Manual Verification (after implementation)

1. Run `pnpm ops release-notes draft v<tag>` with local Vertex ADC and review the printed notes.
2. Run `pnpm ops release-notes list` and `show <tag>`, then `publish <tag>`.
3. Load `/release-notes` and `/sitemap.xml` and confirm the entry appears.
4. Run `draft` on a tag whose commits are all internal and confirm no draft is written.
