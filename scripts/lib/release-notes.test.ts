import { VertexAiService } from "@pokedojo/db";
import { Effect } from "effect";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  buildReleaseNotesPrompt,
  decodeModelNotes,
  filterUserFacingCommits,
  generateReleaseNotes,
  makeReleaseNotesGit,
  parseGitLogOutput,
  ReleaseNotesGitError,
  ReleaseNotesModelError,
  stripBranchCommitList,
} from "./release-notes.js";

const RECORD = (sha: string, subject: string, body: string, files: string[]) =>
  `\x1e${sha}\x1f${subject}\x1f${body}\x1f\n${files.join("\n")}\n`;

const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { force: true, recursive: true });
});

const makeCommit = (
  subject: string,
  files: readonly string[],
  sha = "a".repeat(40),
): { body: string; files: readonly string[]; sha: string; subject: string } => ({
  body: "",
  files,
  sha,
  subject,
});

function makeReleaseRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), "pokedojo-release-notes-"));
  temps.push(repo);
  runGit(repo, ["init", "-q"]);

  writeFileSync(join(repo, "first.txt"), "one\n", "utf8");
  runGit(repo, ["add", "-A"]);
  runGit(repo, ["commit", "-q", "-m", "feat(web): first feature"]);
  runGit(repo, ["tag", "v0.1.0"]);

  writeFileSync(join(repo, "second.txt"), "two\n", "utf8");
  runGit(repo, ["add", "-A"]);
  runGit(repo, ["commit", "-q", "-m", "feat(web): second feature", "-m", "Player-facing detail."]);
  runGit(repo, ["tag", "v0.2.0"]);

  return repo;
}

function runGit(cwd: string, args: readonly string[]): string {
  return execFileSync(
    "git",
    [
      "-c",
      "user.email=test@example.com",
      "-c",
      "user.name=Test",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd, encoding: "utf8" },
  );
}

describe("parseGitLogOutput", () => {
  it("parses multiple records and keeps body text separate from file paths", () => {
    const body = "Adds a thing.\n\nTouches a route:\napps/web/app/routes/not-a-file.tsx";
    const output = [
      RECORD("a".repeat(40), "feat(web): add footer", body, [
        "apps/web/app/root.tsx",
        "apps/web/app/footer.tsx",
      ]),
      RECORD("b".repeat(40), "fix(web): fix layout", "", ["apps/web/app/root.tsx"]),
    ].join("");

    const commits = parseGitLogOutput(output);

    expect(commits).toEqual([
      {
        body,
        files: ["apps/web/app/root.tsx", "apps/web/app/footer.tsx"],
        sha: "a".repeat(40),
        subject: "feat(web): add footer",
      },
      {
        body: "",
        files: ["apps/web/app/root.tsx"],
        sha: "b".repeat(40),
        subject: "fix(web): fix layout",
      },
    ]);
  });

  it("returns no commits for empty output", () => {
    expect(parseGitLogOutput("")).toEqual([]);
  });
});

describe("stripBranchCommitList", () => {
  it("returns null for a branch commit list body", () => {
    expect(stripBranchCommitList("* docs(x): a\n* feat(web): b")).toBeNull();
  });

  it("returns trimmed body text when it is not a branch commit list", () => {
    expect(stripBranchCommitList("  Adds a thing.\n\nAlso fixes a bug.  ")).toBe(
      "Adds a thing.\n\nAlso fixes a bug.",
    );
  });

  it("returns null for a blank body", () => {
    expect(stripBranchCommitList("")).toBeNull();
    expect(stripBranchCommitList("  \n\n  ")).toBeNull();
  });
});

describe("filterUserFacingCommits", () => {
  it("drops docs, test, ci, chore, and refactor subjects", () => {
    const commits = [
      makeCommit("docs(release-notes): add plan", ["apps/web/app/root.tsx"], "1".repeat(40)),
      makeCommit("test: add helper tests", ["apps/web/app/root.tsx"], "2".repeat(40)),
      makeCommit("ci: wire deploy", ["apps/web/app/root.tsx"], "3".repeat(40)),
      makeCommit("chore: bump deps", ["apps/web/app/root.tsx"], "4".repeat(40)),
      makeCommit("refactor(web): simplify layout", ["apps/web/app/root.tsx"], "5".repeat(40)),
      makeCommit("feat(web): add footer privacy notice", ["apps/web/app/root.tsx"], "6".repeat(40)),
    ];

    expect(filterUserFacingCommits(commits).map((commit) => commit.sha)).toEqual(["6".repeat(40)]);
  });

  it("drops commits whose files are all internal or test files", () => {
    const internal = [
      "docs/guide.md",
      ".github/workflows/ci.yml",
      "infra/index.ts",
      "scripts/lib/helper.ts",
      "vendor/lib.ts",
      ".scratch/notes.md",
      "apps/web/app/lib/helper.test.ts",
      "packages/logic/src/foo.spec.ts",
    ];
    const commits = internal.flatMap((file, index) => [
      makeCommit(`feat(web): change ${String(index)}`, [file], `${String(index)}`.padEnd(40, "0")),
    ]);
    commits.push(makeCommit("feat(web): no files", [], "f".repeat(40)));

    expect(filterUserFacingCommits(commits)).toEqual([]);
  });

  it("keeps a user-facing commit and a commit touching a route plus a test file", () => {
    const feature = makeCommit(
      "feat(web): add footer privacy notice",
      ["apps/web/app/root.tsx"],
      "a".repeat(40),
    );
    const routeAndTest = makeCommit(
      "fix(web): fix header menu",
      ["apps/web/app/routes/header.tsx", "apps/web/app/routes/header.test.tsx"],
      "b".repeat(40),
    );
    const scratchLikeDirectory = makeCommit(
      "feat(web): add scratch example",
      ["from-scratch/example.tsx"],
      "c".repeat(40),
    );

    expect(filterUserFacingCommits([feature, routeAndTest, scratchLikeDirectory])).toEqual([
      feature,
      routeAndTest,
      scratchLikeDirectory,
    ]);
  });
});

describe("buildReleaseNotesPrompt", () => {
  it("includes the range, commit subjects, files, and non-list bodies", () => {
    const commits = [
      makeCommit(
        "feat(web): add footer privacy notice",
        ["apps/web/app/root.tsx", "apps/web/app/footer.tsx"],
        "abcdef1234567890".padEnd(40, "0"),
      ),
      {
        ...makeCommit("fix(web): tidy menu", ["apps/web/app/header.tsx"], "bbbbbbb".padEnd(40, "0")),
        body: "Adds a thing.\n\nAlso fixes a bug.",
      },
      {
        ...makeCommit("feat(web): branch list", ["apps/web/app/root.tsx"], "ccccccc".padEnd(40, "0")),
        body: "* docs(x): a\n* feat(web): b",
      },
    ];

    const { prompt, systemPrompt } = buildReleaseNotesPrompt(
      { from: "v0.1.0", to: "v0.2.0" },
      commits,
    );

    expect(prompt).toContain("Release range: v0.1.0..v0.2.0");
    expect(prompt).toContain("- abcdef1 feat(web): add footer privacy notice");
    expect(prompt).toContain("  files: apps/web/app/root.tsx, apps/web/app/footer.tsx");
    expect(prompt).toContain("- bbbbbbb fix(web): tidy menu");
    expect(prompt).toContain("  body: Adds a thing.\n\nAlso fixes a bug.");
    expect(prompt).not.toContain("* docs(x): a");
    expect(prompt).not.toContain("* feat(web): b");

    for (const productName of [
      "Academy",
      "Articles",
      "Newsletter",
      "Toolbelt",
      "Workshop",
      "Deck Check",
      "Card Search",
      "Meta Dashboard",
      "Deck Builder",
      "Dojo",
      "Gym",
      "Katas",
    ]) {
      expect(systemPrompt).toContain(productName);
    }
    expect(systemPrompt).toContain('Return {"notes": []} when nothing is notable.');
  });
});

describe("decodeModelNotes", () => {
  it("trims entries, drops empty strings, and returns an empty list", async () => {
    const notes = await Effect.runPromise(
      decodeModelNotes({ notes: ["  Deck Builder now saves your list.  ", "", "   ", "Two"] }),
    );
    expect(notes).toEqual(["Deck Builder now saves your list.", "Two"]);

    expect(await Effect.runPromise(decodeModelNotes({ notes: [] }))).toEqual([]);
  });

  it("fails with ReleaseNotesModelError for invalid shapes and non-object input", async () => {
    for (const raw of [{ notes: [1] }, null, "nope", 42, []]) {
      const error = await Effect.runPromise(Effect.flip(decodeModelNotes(raw)));
      expect(error).toBeInstanceOf(ReleaseNotesModelError);
      expect(error._tag).toBe("ReleaseNotesModelError");
    }
  });
});

describe("generateReleaseNotes", () => {
  it("calls generateJson with the flash model and decoded prompt", async () => {
    const calls: {
      model: string;
      prompt: string;
      systemPrompt?: string;
    }[] = [];
    const vertex = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => Effect.succeed([]),
      generateContent: () => Effect.succeed(""),
      generateJson: (options: { model: string; prompt: string; systemPrompt?: string }) => {
        calls.push(options);
        return Effect.succeed({ notes: [" Deck Builder now saves your list. "] });
      },
    };
    const commits = [
      makeCommit("feat(web): add footer privacy notice", ["apps/web/app/root.tsx"], "a".repeat(40)),
    ];

    const notes = await Effect.runPromise(
      generateReleaseNotes({ from: "v0.1.0", to: "v0.2.0" }, commits).pipe(
        Effect.provideService(VertexAiService, vertex),
      ),
    );

    expect(notes).toEqual(["Deck Builder now saves your list."]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.model).toBe("gemini-2.5-flash");
    expect(calls[0]?.prompt).toContain("Release range: v0.1.0..v0.2.0");
    expect(calls[0]?.systemPrompt).toContain("PokeDojo");
  });
});

describe("makeReleaseNotesGit", () => {
  it("resolves the previous tag and reads the commit range", async () => {
    const repo = makeReleaseRepo();
    const git = makeReleaseNotesGit(repo);

    const previous = await Effect.runPromise(git.resolvePreviousTag("v0.2.0"));
    expect(previous).toBe("v0.1.0");

    const commits = await Effect.runPromise(git.readCommitRange("v0.1.0", "v0.2.0"));
    expect(commits).toHaveLength(1);
    expect(commits[0]).toMatchObject({
      files: ["second.txt"],
      subject: "feat(web): second feature",
    });
    expect(commits[0]?.body.trim()).toBe("Player-facing detail.");
    expect(commits[0]?.sha).toMatch(/^[0-9a-f]{40}$/);
  });

  it("fails with ReleaseNotesGitError naming the tag when the tag is unknown", async () => {
    const repo = makeReleaseRepo();
    const git = makeReleaseNotesGit(repo);

    const error = await Effect.runPromise(Effect.flip(git.resolvePreviousTag("v9.9.9")));

    expect(error).toBeInstanceOf(ReleaseNotesGitError);
    expect(error.message).toContain("v9.9.9");
  });

  it("fails with ReleaseNotesGitError naming the tag when there is no previous tag", async () => {
    const repo = makeReleaseRepo();
    const git = makeReleaseNotesGit(repo);

    const error = await Effect.runPromise(Effect.flip(git.resolvePreviousTag("v0.1.0")));

    expect(error).toBeInstanceOf(ReleaseNotesGitError);
    expect(error.message).toContain("v0.1.0");
  });
});
