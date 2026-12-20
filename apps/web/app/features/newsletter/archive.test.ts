import type { NewsletterEditionDoc } from "@pokedojo/db";

import { describe, expect, it } from "vitest";

import {
  buildNewsletterArchive,
  findAdjacentPublishedEditions,
  formatEditionDate,
} from "./archive.js";

function makeEdition(id: string, overrides: Partial<NewsletterEditionDoc> = {}): NewsletterEditionDoc {
  return {
    generatedAt: "2026-01-01T00:00:00.000Z",
    id,
    intro: `Intro ${id}`,
    publishedAt: `${id}T06:00:00.000Z`,
    sections: [],
    status: "sent",
    ...overrides,
  };
}

describe("buildNewsletterArchive", () => {
  it("orders by edition date descending even when generatedAt order differs", () => {
    const archive = buildNewsletterArchive([
      makeEdition("2026-12-05", { generatedAt: "2027-01-01T00:00:00.000Z" }),
      makeEdition("2026-12-19", { generatedAt: "2020-01-01T00:00:00.000Z" }),
      makeEdition("2026-11-28", { generatedAt: "2028-01-01T00:00:00.000Z" }),
      makeEdition("2026-12-12", { generatedAt: "2021-01-01T00:00:00.000Z" }),
    ]);

    expect(archive.featured?.id).toBe("2026-12-19");
    expect(
      archive.groups.map((group) => ({
        ids: group.editions.map((edition) => edition.id),
        key: group.key,
        label: group.label,
      })),
    ).toEqual([
      { ids: ["2026-12-12", "2026-12-05"], key: "2026-12", label: "December 2026" },
      { ids: ["2026-11-28"], key: "2026-11", label: "November 2026" },
    ]);
  });

  it("groups remaining editions by month and year in newest-first order", () => {
    const archive = buildNewsletterArchive([
      makeEdition("2026-12-19"),
      makeEdition("2026-12-12"),
      makeEdition("2026-12-05"),
      makeEdition("2026-11-28"),
      makeEdition("2025-12-30"),
    ]);

    expect(archive.featured?.id).toBe("2026-12-19");
    expect(archive.groups.map((group) => ({ ids: group.editions.map((edition) => edition.id), key: group.key, label: group.label }))).toEqual([
      { ids: ["2026-12-12", "2026-12-05"], key: "2026-12", label: "December 2026" },
      { ids: ["2026-11-28"], key: "2026-11", label: "November 2026" },
      { ids: ["2025-12-30"], key: "2025-12", label: "December 2025" },
    ]);
  });

  it("returns an empty archive for no editions", () => {
    expect(buildNewsletterArchive([])).toEqual({ featured: null, groups: [] });
  });
});

describe("findAdjacentPublishedEditions", () => {
  const editions = [
    makeEdition("2026-12-19", { generatedAt: "2020-01-01T00:00:00.000Z" }),
    makeEdition("2026-12-12", { generatedAt: "2029-01-01T00:00:00.000Z" }),
    makeEdition("2026-11-28", { generatedAt: "2021-01-01T00:00:00.000Z" }),
    makeEdition("2026-12-15", { publishedAt: undefined, status: "draft" }),
  ];

  it("links previous older and next newer published editions by edition date", () => {
    const adjacent = findAdjacentPublishedEditions(editions, "2026-12-12");

    expect(adjacent.next?.id).toBe("2026-12-19");
    expect(adjacent.previous?.id).toBe("2026-11-28");
  });

  it("omits neighbors at the ends of the archive", () => {
    const newest = findAdjacentPublishedEditions(editions, "2026-12-19");
    expect(newest.next).toBeNull();
    expect(newest.previous?.id).toBe("2026-12-12");

    const oldest = findAdjacentPublishedEditions(editions, "2026-11-28");
    expect(oldest.previous).toBeNull();
    expect(oldest.next?.id).toBe("2026-12-12");
  });

  it("ignores unpublished editions as neighbors", () => {
    const adjacent = findAdjacentPublishedEditions(editions, "2026-12-15");

    expect(adjacent.next?.id).toBe("2026-12-19");
    expect(adjacent.previous?.id).toBe("2026-12-12");
  });

  it("chooses the nearest newer published neighbor for an unpublished preview", () => {
    const withMultipleNewer = [
      makeEdition("2026-12-19"),
      makeEdition("2026-12-12"),
      makeEdition("2026-11-28"),
      makeEdition("2026-12-05", { publishedAt: undefined, status: "draft" }),
    ];

    const adjacent = findAdjacentPublishedEditions(withMultipleNewer, "2026-12-05");

    expect(adjacent.next?.id).toBe("2026-12-12");
    expect(adjacent.previous?.id).toBe("2026-11-28");
  });

  it("returns null neighbors for a single edition", () => {
    expect(findAdjacentPublishedEditions([makeEdition("2026-12-19")], "2026-12-19")).toEqual({
      next: null,
      previous: null,
    });
  });
});

describe("formatEditionDate", () => {
  it("formats edition ids as readable dates", () => {
    expect(formatEditionDate("2026-12-19")).toBe("December 19, 2026");
  });
});
