import type {
  ReleaseNoteDoc,
  ReleaseNotesQueries as ReleaseNotesQueriesShape,
  VertexAiService as VertexAiServiceShape,
} from "@pokedojo/db";

import {
  ReleaseNoteAlreadyPublishedError,
  ReleaseNoteNotFoundError,
  ReleaseNotesQueries,
  VertexAiService,
} from "@pokedojo/db";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { ReleaseCommit, ReleaseNotesGitService } from "../lib/release-notes.js";

import { ReleaseNotesGit } from "../lib/release-notes.js";
import {
  draftReleaseNotes,
  formatReleaseNoteBullets,
  formatReleaseNoteList,
  publishReleaseNote,
} from "./release-notes.js";

const FIXED_NOW = new Date("2026-12-29T12:00:00.000Z");

const USER_FACING_COMMIT: ReleaseCommit = {
  body: "",
  files: ["apps/web/app/routes/deck-builder.tsx"],
  sha: "a".repeat(40),
  subject: "feat(web): save deck lists",
};

const INTERNAL_COMMIT: ReleaseCommit = {
  body: "",
  files: ["docs/notes.md"],
  sha: "b".repeat(40),
  subject: "docs(release-notes): add plan",
};

function makeFakeGit(
  commits: readonly ReleaseCommit[],
  previousTag = "v0.19.2",
): ReleaseNotesGitService {
  return {
    readCommitRange: () => Effect.succeed(commits),
    resolvePreviousTag: () => Effect.succeed(previousTag),
  };
}

function makeFakeQueries(overrides: Partial<ReleaseNotesQueriesShape> = {}) {
  const saved: ReleaseNoteDoc[] = [];
  const queries: ReleaseNotesQueriesShape = {
    getNote: (tag) => Effect.fail(new ReleaseNoteNotFoundError(tag)),
    listNotes: () => Effect.succeed([]),
    publishNote: () => Effect.void,
    saveDraft: (doc) => {
      saved.push(doc);
      return Effect.void;
    },
    ...overrides,
  };
  return { queries, saved };
}

function makeFakeVertex(notes: readonly string[]) {
  const calls: unknown[] = [];
  const vertex: VertexAiServiceShape = {
    embedBatch: () => Effect.succeed([]),
    embedText: () => Effect.succeed([]),
    generateContent: () => Effect.succeed(""),
    generateJson: (options) => {
      calls.push(options);
      return Effect.succeed({ notes });
    },
  };
  return { calls, vertex };
}

function provideFakes<A, E>(
  effect: Effect.Effect<A, E, ReleaseNotesGitService | ReleaseNotesQueriesShape | VertexAiServiceShape>,
  fakes: {
    git: ReleaseNotesGitService;
    queries: ReleaseNotesQueriesShape;
    vertex: VertexAiServiceShape;
  },
) {
  return effect.pipe(
    Effect.provideService(ReleaseNotesQueries, fakes.queries),
    Effect.provideService(ReleaseNotesGit, fakes.git),
    Effect.provideService(VertexAiService, fakes.vertex),
  );
}

describe("draftReleaseNotes", () => {
  it("generates and saves a draft from user-facing commits", async () => {
    const fakeQueries = makeFakeQueries();
    const fakeVertex = makeFakeVertex(["Deck Builder now saves your list."]);

    const result = await Effect.runPromise(
      provideFakes(draftReleaseNotes("v0.19.3", FIXED_NOW), {
        git: makeFakeGit([USER_FACING_COMMIT]),
        queries: fakeQueries.queries,
        vertex: fakeVertex.vertex,
      }),
    );

    const expectedDoc: ReleaseNoteDoc = {
      generatedAt: FIXED_NOW.toISOString(),
      id: "v0.19.3",
      notes: ["Deck Builder now saves your list."],
      range: { from: "v0.19.2", to: "v0.19.3" },
      status: "draft",
    };
    expect(result).toEqual({ doc: expectedDoc, kind: "draft" });
    expect(fakeQueries.saved).toEqual([expectedDoc]);
    expect(fakeVertex.calls).toHaveLength(1);
  });

  it("returns empty without calling the model or saveDraft when no commits are user-facing", async () => {
    const fakeQueries = makeFakeQueries();
    const fakeVertex = makeFakeVertex(["Should not be used."]);

    const result = await Effect.runPromise(
      provideFakes(draftReleaseNotes("v0.19.3", FIXED_NOW), {
        git: makeFakeGit([INTERNAL_COMMIT]),
        queries: fakeQueries.queries,
        vertex: fakeVertex.vertex,
      }),
    );

    expect(result).toEqual({ from: "v0.19.2", kind: "empty" });
    expect(fakeVertex.calls).toEqual([]);
    expect(fakeQueries.saved).toEqual([]);
  });

  it("returns empty without saveDraft when the model returns no notes", async () => {
    const fakeQueries = makeFakeQueries();
    const fakeVertex = makeFakeVertex([]);

    const result = await Effect.runPromise(
      provideFakes(draftReleaseNotes("v0.19.3", FIXED_NOW), {
        git: makeFakeGit([USER_FACING_COMMIT]),
        queries: fakeQueries.queries,
        vertex: fakeVertex.vertex,
      }),
    );

    expect(result).toEqual({ from: "v0.19.2", kind: "empty" });
    expect(fakeVertex.calls).toHaveLength(1);
    expect(fakeQueries.saved).toEqual([]);
  });

  it("propagates saveDraft already-published errors", async () => {
    const fakeQueries = makeFakeQueries({
      saveDraft: () => Effect.fail(new ReleaseNoteAlreadyPublishedError("v0.19.3")),
    });
    const fakeVertex = makeFakeVertex(["Deck Builder now saves your list."]);

    const error = await Effect.runPromise(
      Effect.flip(
        provideFakes(draftReleaseNotes("v0.19.3", FIXED_NOW), {
          git: makeFakeGit([USER_FACING_COMMIT]),
          queries: fakeQueries.queries,
          vertex: fakeVertex.vertex,
        }),
      ),
    );

    expect(error).toBeInstanceOf(ReleaseNoteAlreadyPublishedError);
    expect(error).toMatchObject({ _tag: "ReleaseNoteAlreadyPublishedError", tag: "v0.19.3" });
  });
});

describe("formatReleaseNoteList", () => {
  it("formats a header and rows with tag, status, dates, and bullet counts", () => {
    const output = formatReleaseNoteList([
      {
        generatedAt: "2026-12-29T12:00:00.000Z",
        id: "v0.19.3",
        notes: ["A", "B"],
        publishedAt: "2026-12-30T00:00:00.000Z",
        range: { from: "v0.19.2", to: "v0.19.3" },
        status: "published",
      },
      {
        generatedAt: "2026-12-28T12:00:00.000Z",
        id: "v0.19.2",
        notes: ["A"],
        range: { from: "v0.19.1", to: "v0.19.2" },
        status: "draft",
      },
    ]);

    const lines = output.split("\n");
    expect(lines[0]).toContain("TAG STATUS GENERATED PUBLISHED NOTES");
    expect(lines[1]).toContain("v0.19.3");
    expect(lines[1]).toContain("published");
    expect(lines[1]).toContain("2026-12-29T12:00:00.000Z");
    expect(lines[1]).toContain("2026-12-30T00:00:00.000Z");
    expect(lines[1]).toMatch(/\b2\b/);
    expect(lines[2]).toContain("v0.19.2");
    expect(lines[2]).toContain("draft");
    expect(lines[2]).toContain("-");
    expect(lines[2]).toMatch(/\b1\b/);
  });
});

describe("formatReleaseNoteBullets", () => {
  it("formats notes as markdown bullets", () => {
    expect(formatReleaseNoteBullets(["A", "B"])).toBe("- A\n- B");
  });
});

describe("publishReleaseNote", () => {
  it("publishes with the current timestamp and returns the tag and publishedAt", async () => {
    const calls: { publishedAt: string; tag: string }[] = [];
    const fakeQueries = makeFakeQueries({
      publishNote: (tag, publishedAt) => {
        calls.push({ publishedAt, tag });
        return Effect.void;
      },
    });

    const result = await Effect.runPromise(
      publishReleaseNote("v0.19.3", FIXED_NOW).pipe(
        Effect.provideService(ReleaseNotesQueries, fakeQueries.queries),
      ),
    );

    expect(calls).toEqual([{ publishedAt: FIXED_NOW.toISOString(), tag: "v0.19.3" }]);
    expect(result).toEqual({ publishedAt: FIXED_NOW.toISOString(), tag: "v0.19.3" });
  });
});
