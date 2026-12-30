import type { ReleaseNoteDoc } from "@pokedojo/db";

import { describe, expect, it } from "vitest";

import { formatReleaseNoteDate, selectVisibleReleaseNotes } from "./notes";

function makeNote(overrides: Partial<ReleaseNoteDoc> = {}): ReleaseNoteDoc {
  return {
    generatedAt: "2026-12-29T12:00:00.000Z",
    id: "v0.19.3",
    notes: ["Added release notes page"],
    publishedAt: "2026-12-29T13:00:00.000Z",
    range: { from: "v0.19.2", to: "v0.19.3" },
    status: "published",
    ...overrides,
  };
}

describe("selectVisibleReleaseNotes", () => {
  it("returns only published notes in production", () => {
    const published = makeNote({ id: "v0.19.3", status: "published" });
    const draft = makeNote({ id: "v0.20.0", publishedAt: undefined, status: "draft" });

    expect(selectVisibleReleaseNotes([draft, published], false)).toEqual([published]);
  });

  it("includes drafts in preview", () => {
    const published = makeNote({ id: "v0.19.3", status: "published" });
    const draft = makeNote({
      generatedAt: "2026-12-30T12:00:00.000Z",
      id: "v0.20.0",
      publishedAt: undefined,
      status: "draft",
    });

    expect(selectVisibleReleaseNotes([published, draft], true).map((note) => note.id)).toEqual([
      "v0.20.0",
      "v0.19.3",
    ]);
  });

  it("sorts by publishedAt descending then generatedAt descending", () => {
    const older = makeNote({
      generatedAt: "2026-12-20T12:00:00.000Z",
      id: "v0.19.1",
      publishedAt: "2026-12-20T13:00:00.000Z",
    });
    const newer = makeNote({
      generatedAt: "2026-12-29T12:00:00.000Z",
      id: "v0.19.3",
      publishedAt: "2026-12-29T13:00:00.000Z",
    });
    const samePublishedAtLaterGenerated = makeNote({
      generatedAt: "2026-12-29T12:30:00.000Z",
      id: "v0.19.3-hotfix",
      publishedAt: "2026-12-29T13:00:00.000Z",
    });

    expect(
      selectVisibleReleaseNotes([older, newer, samePublishedAtLaterGenerated], false).map(
        (note) => note.id,
      ),
    ).toEqual(["v0.19.3-hotfix", "v0.19.3", "v0.19.1"]);
  });

  it("uses generatedAt when a published note has no publishedAt", () => {
    const fallback = makeNote({
      generatedAt: "2026-12-30T12:00:00.000Z",
      id: "v0.19.4",
      publishedAt: undefined,
      status: "published",
    });
    const explicit = makeNote({
      generatedAt: "2026-12-20T12:00:00.000Z",
      id: "v0.19.3",
      publishedAt: "2026-12-29T13:00:00.000Z",
    });

    expect(selectVisibleReleaseNotes([explicit, fallback], false).map((note) => note.id)).toEqual([
      "v0.19.4",
      "v0.19.3",
    ]);
  });
});

describe("formatReleaseNoteDate", () => {
  it("formats an ISO timestamp as a long UTC date", () => {
    expect(formatReleaseNoteDate("2026-12-29T12:00:00.000Z")).toBe("December 29, 2026");
  });
});
