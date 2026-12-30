import type { VertexAiError, VertexParseError } from "@pokedojo/db";

import { VertexAiService } from "@pokedojo/db";
import { Context, Data, Effect, Layer, ParseResult, Schema } from "effect";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

export interface ReleaseCommit {
  readonly body: string;
  readonly files: readonly string[];
  readonly sha: string;
  readonly subject: string;
}

export interface ReleaseNotesGitService {
  readonly readCommitRange: (
    from: string,
    to: string,
  ) => Effect.Effect<readonly ReleaseCommit[], ReleaseNotesGitError>;
  readonly resolvePreviousTag: (tag: string) => Effect.Effect<string, ReleaseNotesGitError>;
}

export class ReleaseNotesGitError extends Data.TaggedError("ReleaseNotesGitError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export class ReleaseNotesModelError extends Data.TaggedError("ReleaseNotesModelError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export const ReleaseNotesGit = Context.GenericTag<ReleaseNotesGitService>(
  "@pokedojo/ReleaseNotesGit",
);

export const ReleaseNotesModelResponseSchema = Schema.Struct({
  notes: Schema.Array(Schema.String),
});

const SYSTEM_PROMPT = [
  "You write release notes for PokeDojo, a competitive Pokémon TCG training site.",
  "You receive commit metadata from one release: conventional commit subject, changed file paths, and sometimes a body.",
  'Return JSON: {"notes": string[]}.',
  "",
  "Rules:",
  "- Include only changes a player can notice.",
  "- Omit internal, tooling, content-authoring, test, and maintenance changes.",
  '- Write from the player\'s side in plain language: "Deck Builder now..." not "feat(workshop):...".',
  "- Use public product names: Academy, Articles, Newsletter, Toolbelt, Workshop, Deck Check, Card Search, Meta Dashboard, Deck Builder, Dojo, Gym, Katas.",
  "- Never mention file paths, routes, collections, services, libraries, or engineering terms.",
  "- One short sentence per note.",
  "- Do not invent details that are not in the commit data.",
  '- Return {"notes": []} when nothing is notable.',
].join("\n");

const DROPPED_COMMIT_TYPES: ReadonlySet<string> = new Set([
  "chore",
  "ci",
  "docs",
  "refactor",
  "test",
]);

const INTERNAL_PATH_PREFIXES = [
  ".github/",
  ".scratch/",
  "docs/",
  "infra/",
  "scripts/",
  "vendor/",
] as const;

const SUBJECT_TYPE_PATTERN = /^([a-z]+)(?:\([^)]*\))?!?:/;
const TEST_FILE_PATTERN = /\.(test|spec)\.[^/]+$/;
const MAX_BUFFER = 10 * 1024 * 1024;
const execFileAsync = promisify(execFile);

export function buildReleaseNotesPrompt(
  range: { readonly from: string; readonly to: string },
  commits: readonly ReleaseCommit[],
): { readonly prompt: string; readonly systemPrompt: string } {
  const lines = [`Release range: ${range.from}..${range.to}`];
  for (const commit of commits) {
    lines.push(`- ${commit.sha.slice(0, 7)} ${commit.subject}`);
    lines.push(`  files: ${commit.files.join(", ")}`);
    const body = stripBranchCommitList(commit.body);
    if (body !== null) lines.push(`  body: ${body}`);
  }
  return { prompt: lines.join("\n"), systemPrompt: SYSTEM_PROMPT };
}

export function decodeModelNotes(
  raw: unknown,
): Effect.Effect<readonly string[], ReleaseNotesModelError> {
  return Schema.decodeUnknown(ReleaseNotesModelResponseSchema)(raw).pipe(
    Effect.mapError(
      (cause) =>
        new ReleaseNotesModelError({
          cause,
          message: `Model returned invalid release notes: ${ParseResult.TreeFormatter.formatErrorSync(cause)}`,
        }),
    ),
    Effect.map(({ notes }) => notes.map((note) => note.trim()).filter((note) => note.length > 0)),
  );
}

export function filterUserFacingCommits(
  commits: readonly ReleaseCommit[],
): readonly ReleaseCommit[] {
  return commits.filter((commit) => {
    const type = SUBJECT_TYPE_PATTERN.exec(commit.subject)?.[1];
    if (type !== undefined && DROPPED_COMMIT_TYPES.has(type)) return false;
    if (commit.files.length === 0) return false;
    return commit.files.some((file) => !isInternalFile(file));
  });
}

export function generateReleaseNotes(
  range: { readonly from: string; readonly to: string },
  commits: readonly ReleaseCommit[],
): Effect.Effect<
  readonly string[],
  ReleaseNotesModelError | VertexAiError | VertexParseError,
  VertexAiService
> {
  return Effect.gen(function* () {
    const vertex = yield* VertexAiService;
    const { prompt, systemPrompt } = buildReleaseNotesPrompt(range, commits);
    const raw = yield* vertex.generateJson({ model: "gemini-2.5-flash", prompt, systemPrompt });
    return yield* decodeModelNotes(raw);
  });
}

export function makeReleaseNotesGit(cwd = process.cwd()): ReleaseNotesGitService {
  const runGit = (args: readonly string[]): Effect.Effect<string, ReleaseNotesGitError> =>
    Effect.tryPromise({
      catch: (cause) =>
        new ReleaseNotesGitError({
          cause,
          message: `git command failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        }),
      try: async () => {
        const { stdout } = await execFileAsync("git", [...args], {
          cwd,
          encoding: "utf8",
          maxBuffer: MAX_BUFFER,
        });
        return stdout;
      },
    });

  return {
    readCommitRange: (from, to) =>
      runGit([
        "log",
        "--no-merges",
        "--format=%x1e%H%x1f%s%x1f%b%x1f",
        "--name-only",
        `${from}..${to}`,
      ]).pipe(Effect.map(parseGitLogOutput)),
    resolvePreviousTag: (tag) =>
      Effect.gen(function* () {
        yield* runGit(["rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`]).pipe(
          Effect.mapError(
            (cause) =>
              new ReleaseNotesGitError({
                cause,
                message: `Unknown release tag "${tag}"`,
              }),
          ),
        );
        const previous = yield* runGit(["describe", "--tags", "--abbrev=0", `${tag}^`]).pipe(
          Effect.mapError(
            (cause) =>
              new ReleaseNotesGitError({
                cause,
                message: `No previous tag before "${tag}"`,
              }),
          ),
        );
        return previous.trim();
      }),
  };
}

export function parseGitLogOutput(output: string): readonly ReleaseCommit[] {
  const commits: ReleaseCommit[] = [];
  for (const record of output.split("\x1e")) {
    if (record.trim().length === 0) continue;
    const [sha = "", subject = "", body = "", filesPart = ""] = record.split("\x1f");
    const files = filesPart
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    commits.push({ body, files, sha: sha.trim(), subject: subject.trim() });
  }
  return commits;
}

export function stripBranchCommitList(body: string): null | string {
  const trimmed = body.trim();
  if (trimmed.length === 0) return null;
  const lines = trimmed
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length > 0 && lines.every((line) => line.startsWith("* "))) return null;
  return trimmed;
}

function isInternalFile(file: string): boolean {
  return (
    INTERNAL_PATH_PREFIXES.some((prefix) => file.startsWith(prefix)) || TEST_FILE_PATTERN.test(file)
  );
}

export const ReleaseNotesGitLive: Layer.Layer<ReleaseNotesGitService> = Layer.succeed(
  ReleaseNotesGit,
  makeReleaseNotesGit(),
);
