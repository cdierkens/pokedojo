import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { NewsletterEdition } from "../../../summarize/types.js";

import { createNewsletterSink } from "../sink.js";

// ---------------------------------------------------------------------------
// Mock Firestore
// ---------------------------------------------------------------------------

interface MockDocRef {
  readonly collection: string;
  readonly id: string;
}

interface MockFirestoreOptions {
  readonly existing?: Readonly<Record<string, Record<string, unknown>>>;
  readonly transactionError?: Error;
}

interface MockTransaction {
  readonly get: (ref: MockDocRef) => Promise<{
    readonly data: () => Record<string, unknown> | undefined;
    readonly exists: boolean;
  }>;
  readonly set: (ref: MockDocRef, data: Record<string, unknown>) => void;
}

function makeEdition(overrides: Partial<NewsletterEdition> = {}): NewsletterEdition {
  return {
    generatedAt: "2026-05-28T10:00:00Z",
    id: "2026-05-28",
    intro: "This week in competitive Pokémon TCG...",
    sections: [
      {
        category: "tournament-results",
        emoji: "🏆",
        stories: [
          {
            blurb: "Charizard ex dominated the weekend.",
            headline: "Charizard ex Wins NAIC",
            sources: [{ label: "PokéBeach", title: "NAIC Results", url: "https://example.com" }],
          },
        ],
      },
    ],
    ...overrides,
  };
}

function makeMockFirestore(options: MockFirestoreOptions = {}) {
  const editions = new Map<string, Record<string, unknown>>(
    Object.entries(options.existing ?? {}).map(([id, data]) => [id, { ...data }]),
  );
  const appearances = new Map<string, Record<string, unknown>>();
  const written: Record<string, unknown>[] = [];
  const appearanceWrites: Record<string, unknown>[] = [];

  const writeDoc = (collection: string, id: string, data: Record<string, unknown>) => {
    if (collection === "creator_appearances") {
      appearances.set(id, { ...data });
      appearanceWrites.push({ ...data, _docId: id });
      return;
    }
    editions.set(id, { ...data });
    written.push({ ...data, _docId: id });
  };

  const mapFor = (collection: string) =>
    collection === "creator_appearances" ? appearances : editions;

  const makeTx = (): MockTransaction => {
    let hasWritten = false;
    return {
      get: async (ref) => {
        if (hasWritten) {
          return Promise.reject(new Error("Firestore transactions require all reads to be executed before all writes."));
        }
        const docs = mapFor(ref.collection);
        return {
          data: () => docs.get(ref.id),
          exists: docs.has(ref.id),
        };
      },
      set: (ref, data) => {
        hasWritten = true;
        writeDoc(ref.collection, ref.id, data);
      },
    };
  };

  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Minimal mock for unit tests
  const db = {
    collection: (name: string) => ({
      doc: (id: string): MockDocRef => ({ collection: name, id }),
    }),
    runTransaction: async (fn: (transaction: MockTransaction) => Promise<unknown>) => {
      if (options.transactionError) return Promise.reject(options.transactionError);
      return fn(makeTx());
    },
  } as unknown as FirebaseFirestore.Firestore;

  return { appearances, appearanceWrites, db, stored: editions, written };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Newsletter Sink", () => {
  it("writes edition to Firestore", async () => {
    const { db, written } = makeMockFirestore();
    const sink = createNewsletterSink(db);
    const edition = makeEdition();

    const result = await Effect.runPromise(
      sink.write([edition], {
        params: {},
        pipelineName: "newsletter",
        runId: "test-run-1",
      }),
    );

    expect(result.collection).toBe("newsletter_editions");
    expect(result.documentsWritten).toBe(1);
    expect(written).toHaveLength(1);
    expect(written[0]?._docId).toBe("2026-05-28");
    expect(written[0]?.status).toBe("draft");
  });

  it("writes multiple editions", async () => {
    const { db, written } = makeMockFirestore();
    const sink = createNewsletterSink(db);

    const editions: NewsletterEdition[] = [
      makeEdition({ generatedAt: "2026-05-21T10:00:00Z", id: "2026-05-21", intro: "Week 1", sections: [] }),
      makeEdition({ generatedAt: "2026-05-28T10:00:00Z", id: "2026-05-28", intro: "Week 2", sections: [] }),
    ];

    const result = await Effect.runPromise(
      sink.write(editions, { params: {}, pipelineName: "newsletter", runId: "run-2" }),
    );

    expect(result.documentsWritten).toBe(2);
    expect(written).toHaveLength(2);
  });

  it("records creator appearances atomically with a new edition", async () => {
    const { appearances, appearanceWrites, db } = makeMockFirestore();
    const sink = createNewsletterSink(db);

    await Effect.runPromise(
      sink.write([makeEdition()], { params: {}, pipelineName: "newsletter", runId: "run-appearances" }),
    );

    expect(appearanceWrites).toHaveLength(1);
    const storedAppearance = appearances.get("2026-05-28__Pok%C3%A9Beach");
    expect(storedAppearance).toMatchObject({
      creatorId: "PokéBeach",
      editionId: "2026-05-28",
      storyCount: 1,
    });
    expect(typeof storedAppearance?.featuredAt).toBe("string");
  });

  it("does not overwrite an existing edition on duplicate delivery", async () => {
    const original = {
      createdAt: "2026-05-28T10:01:00Z",
      generatedAt: "2026-05-28T10:00:00Z",
      id: "2026-05-28",
      intro: "First run intro",
      sections: [],
      status: "draft",
    };
    const { appearanceWrites, db, stored, written } = makeMockFirestore({
      existing: { "2026-05-28": original },
    });
    const sink = createNewsletterSink(db);

    const result = await Effect.runPromise(
      sink.write([makeEdition({ intro: "Duplicate run intro" })], {
        params: {},
        pipelineName: "newsletter",
        runId: "duplicate-run",
      }),
    );

    expect(result.documentsWritten).toBe(0);
    expect(written).toHaveLength(0);
    expect(appearanceWrites).toHaveLength(0);
    expect(stored.get("2026-05-28")?.intro).toBe("First run intro");
    expect(stored.get("2026-05-28")?.createdAt).toBe("2026-05-28T10:01:00Z");
  });

  it("is idempotent when the same edition is written twice", async () => {
    const { appearances, appearanceWrites, db, stored, written } = makeMockFirestore();
    const sink = createNewsletterSink(db);
    const first = makeEdition({ generatedAt: "2026-05-28T10:00:00Z", intro: "First" });
    const second = makeEdition({
      generatedAt: "2026-05-28T10:05:00Z",
      intro: "Second",
      sections: [
        {
          category: "tournament-results",
          emoji: "🏆",
          stories: [
            {
              blurb: "First story",
              headline: "First headline",
              sources: [{ label: "PokéBeach", title: "Story 1", url: "https://example.com/1" }],
            },
            {
              blurb: "Second story",
              headline: "Second headline",
              sources: [{ label: "PokéBeach", title: "Story 2", url: "https://example.com/2" }],
            },
          ],
        },
      ],
    });

    const firstResult = await Effect.runPromise(
      sink.write([first], { params: {}, pipelineName: "newsletter", runId: "run-1" }),
    );
    const secondResult = await Effect.runPromise(
      sink.write([second], { params: {}, pipelineName: "newsletter", runId: "run-2" }),
    );

    expect(firstResult.documentsWritten).toBe(1);
    expect(secondResult.documentsWritten).toBe(0);
    expect(written).toHaveLength(1);
    expect(appearanceWrites).toHaveLength(1);
    expect(appearances.get("2026-05-28__Pok%C3%A9Beach")?.storyCount).toBe(1);
    expect(stored.get("2026-05-28")?.intro).toBe("First");
    expect(stored.get("2026-05-28")?.generatedAt).toBe("2026-05-28T10:00:00Z");
  });

  it("writes only missing editions in a mixed batch", async () => {
    const existing = { id: "2026-05-21", intro: "Existing", status: "draft" };
    const { db, stored, written } = makeMockFirestore({
      existing: { "2026-05-21": existing },
    });
    const sink = createNewsletterSink(db);

    const result = await Effect.runPromise(
      sink.write(
        [
          makeEdition({ id: "2026-05-21", intro: "Overwrite attempt", sections: [] }),
          makeEdition({ id: "2026-05-28", intro: "New edition" }),
        ],
        { params: {}, pipelineName: "newsletter", runId: "run-3" },
      ),
    );

    expect(result.documentsWritten).toBe(1);
    expect(written).toHaveLength(1);
    expect(written[0]?._docId).toBe("2026-05-28");
    expect(stored.get("2026-05-21")?.intro).toBe("Existing");
    expect(stored.get("2026-05-28")?.intro).toBe("New edition");
  });

  it("maps transaction failures to SinkWriteError", async () => {
    const { db } = makeMockFirestore({
      transactionError: new Error("transaction unavailable"),
    });
    const sink = createNewsletterSink(db);

    const result = await Effect.runPromise(
      Effect.either(
        sink.write([makeEdition()], {
          params: {},
          pipelineName: "newsletter",
          runId: "run-fail",
        }),
      ),
    );

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left._tag).toBe("SinkWriteError");
      expect(result.left.collection).toBe("newsletter_editions");
      expect(result.left.message).toContain("2026-05-28");
    }
  });
});
