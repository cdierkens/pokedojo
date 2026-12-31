/**
 * `pnpm ops release-notes` — release note drafting and publishing workflow.
 *
 * Usage:
 *   pnpm ops release-notes draft <tag>
 *   pnpm ops release-notes list
 *   pnpm ops release-notes show <tag>
 *   pnpm ops release-notes publish <tag>
 */
import { Args, Command } from "@effect/cli";
import {
  type ReleaseNoteDoc,
  type ReleaseNotesPublishError,
  ReleaseNotesQueries,
  ReleaseNotesQueriesLive,
  type ReleaseNotesWriteError,
  type VertexAiError,
  VertexAiLive,
  VertexAiService,
  type VertexParseError,
} from "@pokedojo/db";
import { Effect, Layer } from "effect";

import {
  filterUserFacingCommits,
  generateReleaseNotes,
  ReleaseNotesGit,
  type ReleaseNotesGitError,
  ReleaseNotesGitLive,
  type ReleaseNotesGitService,
  type ReleaseNotesModelError,
} from "../lib/release-notes.js";

export type DraftReleaseNotesResult =
  | { readonly doc: ReleaseNoteDoc; readonly kind: "draft"; }
  | { readonly from: string; readonly kind: "empty"; };

export function draftReleaseNotes(
  tag: string,
  now: Date = new Date(),
): Effect.Effect<
  DraftReleaseNotesResult,
  | ReleaseNotesGitError
  | ReleaseNotesModelError
  | ReleaseNotesWriteError
  | VertexAiError
  | VertexParseError,
  ReleaseNotesGitService | ReleaseNotesQueries | VertexAiService
> {
  return Effect.gen(function* () {
    const git = yield* ReleaseNotesGit;
    const queries = yield* ReleaseNotesQueries;
    const from = yield* git.resolvePreviousTag(tag);
    const commits = yield* git.readCommitRange(from, tag);
    const userFacing = filterUserFacingCommits(commits);
    if (userFacing.length === 0) {
      const empty: DraftReleaseNotesResult = { from, kind: "empty" };
      return empty;
    }

    const notes = yield* generateReleaseNotes({ from, to: tag }, userFacing);
    if (notes.length === 0) {
      const empty: DraftReleaseNotesResult = { from, kind: "empty" };
      return empty;
    }

    const doc: ReleaseNoteDoc = {
      generatedAt: now.toISOString(),
      id: tag,
      notes: [...notes],
      range: { from, to: tag },
      status: "draft",
    };
    yield* queries.saveDraft(doc);
    return { doc, kind: "draft" };
  });
}

export function formatReleaseNoteBullets(notes: readonly string[]): string {
  return notes.map((note) => `- ${note}`).join("\n");
}

export function formatReleaseNoteList(notes: readonly ReleaseNoteDoc[]): string {
  const header = "TAG STATUS GENERATED PUBLISHED NOTES";
  const rows = notes.map((note) =>
    [
      note.id,
      note.status,
      note.generatedAt,
      note.publishedAt ?? "-",
      String(note.notes.length),
    ].join(" "),
  );
  return [header, ...rows].join("\n");
}

export function publishReleaseNote(
  tag: string,
  now: Date = new Date(),
): Effect.Effect<
  { readonly publishedAt: string; readonly tag: string; },
  ReleaseNotesPublishError,
  ReleaseNotesQueries
> {
  return Effect.gen(function* () {
    const queries = yield* ReleaseNotesQueries;
    const publishedAt = now.toISOString();
    yield* queries.publishNote(tag, publishedAt);
    return { publishedAt, tag };
  });
}

const handleError = (prefix: string) => (error: unknown) =>
  Effect.sync(() => {
    process.stderr.write(`${prefix}: ${String(error)}\n`);
    process.exitCode = 1;
  });

const tagArg = Args.text({ name: "tag" }).pipe(
  Args.withDescription("Release tag (for example v0.19.3)"),
);

const DraftLayer = Layer.mergeAll(ReleaseNotesQueriesLive, ReleaseNotesGitLive, VertexAiLive);

const draftCommand = Command.make("draft", { tag: tagArg }).pipe(
  Command.withDescription("Generate a draft release note from commits since the previous tag"),
  Command.withHandler(({ tag }) =>
    draftReleaseNotes(tag).pipe(
      Effect.tap((result) =>
        Effect.sync(() => {
          if (result.kind === "empty") {
            process.stdout.write(`No user-facing changes since ${result.from}.\n`);
            return;
          }
          process.stdout.write(
            `Saved draft release note ${result.doc.id}:\n${formatReleaseNoteBullets(result.doc.notes)}\n`,
          );
        }),
      ),
      Effect.provide(DraftLayer),
      Effect.catchAll(handleError("Failed to draft release note")),
    ),
  ),
);

const listCommand = Command.make("list").pipe(
  Command.withDescription("List recent release notes with status, dates, and bullet counts"),
  Command.withHandler(() =>
    Effect.gen(function* () {
      const queries = yield* ReleaseNotesQueries;
      const notes = yield* queries.listNotes();
      yield* Effect.sync(() => {
        process.stdout.write(`${formatReleaseNoteList(notes)}\n`);
      });
    }).pipe(
      Effect.provide(ReleaseNotesQueriesLive),
      Effect.catchAll(handleError("Failed to list release notes")),
    ),
  ),
);

const showCommand = Command.make("show", { tag: tagArg }).pipe(
  Command.withDescription("Show release note bullets for a tag"),
  Command.withHandler(({ tag }) =>
    Effect.gen(function* () {
      const queries = yield* ReleaseNotesQueries;
      const note = yield* queries.getNote(tag);
      yield* Effect.sync(() => {
        process.stdout.write(`${formatReleaseNoteBullets(note.notes)}\n`);
      });
    }).pipe(
      Effect.provide(ReleaseNotesQueriesLive),
      Effect.catchAll(handleError("Failed to show release note")),
    ),
  ),
);

const publishCommand = Command.make("publish", { tag: tagArg }).pipe(
  Command.withDescription("Publish a draft release note"),
  Command.withHandler(({ tag }) =>
    publishReleaseNote(tag).pipe(
      Effect.tap((result) =>
        Effect.sync(() => {
          process.stdout.write(
            `Published release note ${result.tag} at ${result.publishedAt}\n`,
          );
        }),
      ),
      Effect.provide(ReleaseNotesQueriesLive),
      Effect.catchAll(handleError("Failed to publish release note")),
    ),
  ),
);

export const releaseNotesCommand = Command.make("release-notes").pipe(
  Command.withDescription("Release notes drafting and publishing workflow"),
  Command.withSubcommands([draftCommand, listCommand, showCommand, publishCommand]),
);
