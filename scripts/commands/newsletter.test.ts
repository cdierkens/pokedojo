import type { NewsletterEditionDoc } from "@pokedojo/db";

import { EditionNotFoundError, EditionPublishConflictError, NewsletterQueries } from "@pokedojo/db";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  backfillPublished,
  formatEditionList,
  parseSendScriptArgs,
  publishNewsletter,
} from "./newsletter.js";

function makeEdition(overrides: Partial<NewsletterEditionDoc> = {}): NewsletterEditionDoc {
  return {
    generatedAt: "2026-12-19T05:00:00.000Z",
    id: "2026-12-19",
    intro: "Week in review.",
    sections: [
      {
        category: "meta",
        emoji: "📈",
        stories: [
          {
            blurb: "Meta blurb.",
            headline: "Meta headline",
            sources: [{ label: "Limitless", title: "Meta", url: "https://example.com/meta" }],
          },
        ],
      },
      {
        category: "events",
        emoji: "🏆",
        stories: [
          {
            blurb: "Event blurb.",
            headline: "Event headline",
            sources: [{ label: "Limitless", title: "Events", url: "https://example.com/events" }],
          },
          {
            blurb: "Second event blurb.",
            headline: "Second event headline",
            sources: [{ label: "Limitless", title: "Events 2", url: "https://example.com/events-2" }],
          },
        ],
      },
    ],
    status: "draft",
    ...overrides,
  };
}

function makeFakeQueries(editions: NewsletterEditionDoc[]) {
  const publishCalls: { id: string; publishedAt: string }[] = [];
  const updates: { id: string; publishedAt: string }[] = [];

  const queries: NewsletterQueries = {
    getEdition: (id) => {
      const found = editions.find((edition) => edition.id === id);
      return found === undefined
        ? Effect.fail(new EditionNotFoundError(id))
        : Effect.succeed(found);
    },
    listEditions: () => Effect.succeed(editions),
    publishEdition: (id, publishedAt) => {
      publishCalls.push({ id, publishedAt });
      return Effect.void;
    },
    setPublishedAt: (id, publishedAt) => {
      updates.push({ id, publishedAt });
      const found = editions.find((edition) => edition.id === id);
      if (found !== undefined) {
        Object.assign(found, { publishedAt });
      }
      return Effect.void;
    },
    transitionEditionStatus: () => Effect.void,
    updateEditionStatus: () => Effect.void,
  };

  return { publishCalls, queries, updates };
}

describe("ops newsletter command helpers", () => {
  it("formats edition list with id, status, dates, and section/story counts", () => {
    const output = formatEditionList([
      makeEdition({
        id: "2026-12-19",
        publishedAt: "2026-12-20T05:00:00.000Z",
        sentAt: "2026-12-20T06:00:00.000Z",
        status: "sent",
      }),
      makeEdition({ id: "2026-12-12", status: "approved" }),
    ]);

    expect(output).toContain("2026-12-19");
    expect(output).toContain("sent");
    expect(output).toContain("2026-12-20T05:00:00.000Z");
    expect(output).toContain("2026-12-20T06:00:00.000Z");
    expect(output).toContain("2026-12-12");
    expect(output).toContain("approved");
    expect(output).toMatch(/2\s+3/);
    expect(output).toContain("-");
  });

  it("publishes an edition with the current timestamp", async () => {
    const fake = makeFakeQueries([makeEdition()]);

    const result = await Effect.runPromise(
      publishNewsletter("2026-12-19", new Date("2026-12-20T05:00:00.000Z")).pipe(
        Effect.provideService(NewsletterQueries, fake.queries),
      ),
    );

    expect(result).toEqual({
      editionId: "2026-12-19",
      publishedAt: "2026-12-20T05:00:00.000Z",
    });
    expect(fake.publishCalls).toEqual([
      { id: "2026-12-19", publishedAt: "2026-12-20T05:00:00.000Z" },
    ]);
  });

  it("propagates publish conflicts from the query layer", async () => {
    const failing = makeFakeQueries([]);
    const queries: NewsletterQueries = {
      ...failing.queries,
      publishEdition: (id) =>
        Effect.fail(
          new EditionPublishConflictError({
            editionId: id,
            message: `Edition ${id} is already published`,
          }),
        ),
    };

    const exit = await Effect.runPromiseExit(
      publishNewsletter("2026-12-19", new Date("2026-12-20T05:00:00.000Z")).pipe(
        Effect.provideService(NewsletterQueries, queries),
      ),
    );

    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure" || exit.cause._tag !== "Fail") return;
    expect(exit.cause.error).toMatchObject({
      _tag: "EditionPublishConflictError",
      editionId: "2026-12-19",
    });
  });

  it("backfill dry-run reports candidates without writing", async () => {
    const editions = [
      makeEdition({ id: "2026-12-05", status: "draft" }),
      makeEdition({
        id: "2026-12-12",
        sentAt: "2026-12-13T06:00:00.000Z",
        status: "sent",
      }),
      makeEdition({ id: "2026-12-19", status: "approved" }),
      makeEdition({
        id: "2026-11-28",
        publishedAt: "2026-11-29T05:00:00.000Z",
        status: "sent",
      }),
    ];
    const fake = makeFakeQueries(editions);

    const result = await Effect.runPromise(
      backfillPublished(false).pipe(
        Effect.provideService(NewsletterQueries, fake.queries),
      ),
    );

    expect(result).toEqual({
      appliedCount: 0,
      candidates: [
        {
          id: "2026-12-12",
          publishedAt: "2026-12-13T06:00:00.000Z",
          status: "sent",
        },
        {
          id: "2026-12-19",
          publishedAt: "2026-12-19T05:00:00.000Z",
          status: "approved",
        },
      ],
    });
    expect(fake.updates).toEqual([]);
  });

  it("parses wrapper send args preserving dry-run default", () => {
    expect(parseSendScriptArgs(["2026-12-19", "--dry-run"])).toEqual({
      confirm: false,
      editionId: "2026-12-19",
    });
    expect(parseSendScriptArgs(["2026-12-19"])).toEqual({
      confirm: true,
      editionId: "2026-12-19",
    });
    expect(parseSendScriptArgs([])).toBeNull();
  });

  it("backfill --apply writes missing publishedAt values and is idempotent", async () => {
    const editions = [
      makeEdition({ id: "2026-12-05", status: "draft" }),
      makeEdition({
        id: "2026-12-12",
        sentAt: "2026-12-13T06:00:00.000Z",
        status: "sent",
      }),
      makeEdition({ id: "2026-12-19", status: "approved" }),
    ];
    const fake = makeFakeQueries(editions);

    const first = await Effect.runPromise(
      backfillPublished(true).pipe(Effect.provideService(NewsletterQueries, fake.queries)),
    );
    const second = await Effect.runPromise(
      backfillPublished(true).pipe(Effect.provideService(NewsletterQueries, fake.queries)),
    );

    expect(first.appliedCount).toBe(2);
    expect(fake.updates).toEqual([
      { id: "2026-12-12", publishedAt: "2026-12-13T06:00:00.000Z" },
      { id: "2026-12-19", publishedAt: "2026-12-19T05:00:00.000Z" },
    ]);
    expect(editions.find((edition) => edition.id === "2026-12-05")?.publishedAt).toBeUndefined();
    expect(editions.find((edition) => edition.id === "2026-12-12")?.publishedAt).toBe(
      "2026-12-13T06:00:00.000Z",
    );
    expect(second).toEqual({ appliedCount: 0, candidates: [] });
  });
});
