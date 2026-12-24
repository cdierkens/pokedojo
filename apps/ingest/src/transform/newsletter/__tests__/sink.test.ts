import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { NewsletterEdition } from "../../../summarize/types.js";
import type { DraftApprovalEdition, DraftApprovalNotifierService } from "../notify.js";

import { DisabledDraftApprovalNotifier, DraftApprovalNotificationError } from "../notify.js";
import { createNewsletterSink } from "../sink.js";

const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

interface MockDocRef {
  readonly collection: string;
  readonly id: string;
}

// ---------------------------------------------------------------------------
// Mock Firestore
// ---------------------------------------------------------------------------

interface MockFirestoreOptions {
  readonly existing?: Readonly<Record<string, Record<string, unknown>>>;
  readonly transactionError?: Error;
  readonly updateError?: Error;
}

interface MockTransaction {
  readonly get: (ref: MockDocRef) => Promise<{
    readonly data: () => Record<string, unknown> | undefined;
    readonly exists: boolean;
  }>;
  readonly set: (ref: MockDocRef, data: Record<string, unknown>) => void;
}

function expectIsoTimestamp(value: unknown): void {
  expect(typeof value).toBe("string");
  if (typeof value !== "string") return;
  expect(value).toMatch(ISO_TIMESTAMP_PATTERN);
  expect(new Date(value).toISOString()).toBe(value);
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

function makeFakeNotifier(options: {
  readonly enabled?: boolean;
  readonly failWith?: DraftApprovalNotificationError;
} = {}) {
  const calls: DraftApprovalEdition[] = [];
  let failNext = options.failWith;

  const notifier: DraftApprovalNotifierService = {
    enabled: options.enabled ?? true,
    notifyDraftReady: (edition) => {
      calls.push(edition);
      if (failNext) {
        const error = failNext;
        return Effect.fail(error);
      }
      return Effect.void;
    },
  };

  return {
    calls,
    notifier,
    setFailure: (error: DraftApprovalNotificationError | undefined) => {
      failNext = error;
    },
  };
}

function makeMockFirestore(options: MockFirestoreOptions = {}) {
  const editions = new Map<string, Record<string, unknown>>(
    Object.entries(options.existing ?? {}).map(([id, data]) => [id, { ...data }]),
  );
  const appearances = new Map<string, Record<string, unknown>>();
  const written: Record<string, unknown>[] = [];
  const appearanceWrites: Record<string, unknown>[] = [];
  const updates: Record<string, unknown>[] = [];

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
      doc: (id: string) => ({
        collection: name,
        id,
        update: async (data: Record<string, unknown>) => {
          if (options.updateError) return Promise.reject(options.updateError);
          const docs = mapFor(name);
          const current = docs.get(id);
          if (!current) return Promise.reject(new Error(`Document ${name}/${id} not found`));
          docs.set(id, { ...current, ...data });
          updates.push({ ...data, _docId: id });
          return Promise.resolve();
        },
      }),
    }),
    runTransaction: async (fn: (transaction: MockTransaction) => Promise<unknown>) => {
      if (options.transactionError) return Promise.reject(options.transactionError);
      return fn(makeTx());
    },
  } as unknown as FirebaseFirestore.Firestore;

  return { appearances, appearanceWrites, db, stored: editions, updates, written };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Newsletter Sink", () => {
  it("writes edition to Firestore", async () => {
    const { db, written } = makeMockFirestore();
    const sink = createNewsletterSink(db, DisabledDraftApprovalNotifier);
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
    const sink = createNewsletterSink(db, DisabledDraftApprovalNotifier);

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
    const sink = createNewsletterSink(db, DisabledDraftApprovalNotifier);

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
    const sink = createNewsletterSink(db, DisabledDraftApprovalNotifier);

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
    const sink = createNewsletterSink(db, DisabledDraftApprovalNotifier);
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
    const sink = createNewsletterSink(db, DisabledDraftApprovalNotifier);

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
    const sink = createNewsletterSink(db, DisabledDraftApprovalNotifier);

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
      if (result.left._tag === "SinkWriteError") {
        expect(result.left.collection).toBe("newsletter_editions");
        expect(result.left.message).toContain("2026-05-28");
      }
    }
  });

  it("notifies once for a new draft and records approvalNotifiedAt", async () => {
    const { db, stored, written } = makeMockFirestore();
    const { calls, notifier } = makeFakeNotifier();
    const sink = createNewsletterSink(db, notifier);

    const result = await Effect.runPromise(
      sink.write([makeEdition()], { params: {}, pipelineName: "newsletter", runId: "run-notify" }),
    );

    expect(result.documentsWritten).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.id).toBe("2026-05-28");
    expect(written[0]?.approvalNotifiedAt).toBeUndefined();
    expectIsoTimestamp(stored.get("2026-05-28")?.approvalNotifiedAt);
  });

  it("re-attempts an existing unnotified draft without rewriting it", async () => {
    const existing = {
      approvalNotificationEligible: true,
      createdAt: "2026-05-28T10:00:00Z",
      generatedAt: "2026-05-28T10:00:00Z",
      id: "2026-05-28",
      intro: "Original draft",
      sections: [],
      status: "draft",
    };
    const { appearanceWrites, db, stored, updates, written } = makeMockFirestore({
      existing: { "2026-05-28": existing },
    });
    const { calls, notifier } = makeFakeNotifier();
    const sink = createNewsletterSink(db, notifier);

    const result = await Effect.runPromise(
      sink.write([makeEdition({ intro: "Retry attempt" })], {
        params: {},
        pipelineName: "newsletter",
        runId: "run-retry-existing",
      }),
    );

    expect(result.documentsWritten).toBe(0);
    expect(written).toHaveLength(0);
    expect(appearanceWrites).toHaveLength(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.id).toBe("2026-05-28");
    expect(stored.get("2026-05-28")?.intro).toBe("Original draft");
    expectIsoTimestamp(stored.get("2026-05-28")?.approvalNotifiedAt);
    expect(updates).toHaveLength(1);
  });

  it("skips an existing draft that already has approvalNotifiedAt", async () => {
    const notifiedAt = "2026-05-28T10:05:00.000Z";
    const existing = {
      approvalNotificationEligible: true,
      approvalNotifiedAt: notifiedAt,
      id: "2026-05-28",
      intro: "Already notified",
      sections: [],
      status: "draft",
    };
    const { db, stored, updates } = makeMockFirestore({
      existing: { "2026-05-28": existing },
    });
    const { calls, notifier } = makeFakeNotifier();
    const sink = createNewsletterSink(db, notifier);

    const result = await Effect.runPromise(
      sink.write([makeEdition()], { params: {}, pipelineName: "newsletter", runId: "run-skip" }),
    );

    expect(result.documentsWritten).toBe(0);
    expect(calls).toHaveLength(0);
    expect(updates).toHaveLength(0);
    expect(stored.get("2026-05-28")?.approvalNotifiedAt).toBe(notifiedAt);
  });

  it("skips existing non-draft editions without approvalNotifiedAt", async () => {
    for (const status of ["approved", "sending", "sent"]) {
      const { db, stored, updates } = makeMockFirestore({
        existing: {
          "2026-05-28": {
            id: "2026-05-28",
            intro: "Old edition",
            sections: [],
            status,
          },
        },
      });
      const { calls, notifier } = makeFakeNotifier();
      const sink = createNewsletterSink(db, notifier);

      const result = await Effect.runPromise(
        sink.write([makeEdition()], {
          params: {},
          pipelineName: "newsletter",
          runId: `run-skip-${status}`,
        }),
      );

      expect(result.documentsWritten).toBe(0);
      expect(calls).toHaveLength(0);
      expect(updates).toHaveLength(0);
      expect(stored.get("2026-05-28")?.approvalNotifiedAt).toBeUndefined();
    }
  });

  it("fails typed when notification fails and preserves the draft", async () => {
    const { appearanceWrites, db, stored } = makeMockFirestore();
    const notificationError = new DraftApprovalNotificationError({
      editionId: "2026-05-28",
      kind: "provider",
      message: "provider down",
    });
    const { notifier } = makeFakeNotifier({ failWith: notificationError });
    const sink = createNewsletterSink(db, notifier);

    const result = await Effect.runPromise(
      Effect.either(
        sink.write([makeEdition()], {
          params: {},
          pipelineName: "newsletter",
          runId: "run-notify-fail",
        }),
      ),
    );

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left._tag).toBe("DraftApprovalNotificationError");
      if (result.left._tag === "DraftApprovalNotificationError") {
        expect(result.left.kind).toBe("provider");
      }
    }
    expect(stored.get("2026-05-28")?.status).toBe("draft");
    expect(stored.get("2026-05-28")?.approvalNotifiedAt).toBeUndefined();
    expect(appearanceWrites).toHaveLength(1);
  });

  it("fails with SinkWriteError when recording approvalNotifiedAt fails", async () => {
    const { db, stored } = makeMockFirestore({
      updateError: new Error("update unavailable"),
    });
    const { calls, notifier } = makeFakeNotifier();
    const sink = createNewsletterSink(db, notifier);

    const result = await Effect.runPromise(
      Effect.either(
        sink.write([makeEdition()], {
          params: {},
          pipelineName: "newsletter",
          runId: "run-marker-fail",
        }),
      ),
    );

    expect(calls).toHaveLength(1);
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left._tag).toBe("SinkWriteError");
      if (result.left._tag === "SinkWriteError") {
        expect(result.left.collection).toBe("newsletter_editions");
        expect(result.left.message).toContain("2026-05-28");
      }
    }
    expect(stored.get("2026-05-28")?.approvalNotifiedAt).toBeUndefined();
  });

  it("notifies only pending editions in a mixed batch", async () => {
    const alreadyNotifiedAt = "2026-05-21T10:05:00.000Z";
    const { appearanceWrites, db, stored } = makeMockFirestore({
      existing: {
        "2026-05-21": {
          approvalNotificationEligible: true,
          approvalNotifiedAt: alreadyNotifiedAt,
          id: "2026-05-21",
          intro: "Notified",
          sections: [],
          status: "draft",
        },
        "2026-05-22": {
          approvalNotificationEligible: true,
          id: "2026-05-22",
          intro: "Pending",
          sections: [],
          status: "draft",
        },
      },
    });
    const { calls, notifier } = makeFakeNotifier();
    const sink = createNewsletterSink(db, notifier);

    const result = await Effect.runPromise(
      sink.write(
        [
          makeEdition({ id: "2026-05-21", intro: "Notified attempt", sections: [] }),
          makeEdition({ id: "2026-05-22", intro: "Pending attempt", sections: [] }),
          makeEdition({ id: "2026-05-28", intro: "New edition" }),
        ],
        { params: {}, pipelineName: "newsletter", runId: "run-mixed" },
      ),
    );

    expect(result.documentsWritten).toBe(1);
    expect(calls.map((edition) => edition.id)).toEqual(["2026-05-22", "2026-05-28"]);
    expect(stored.get("2026-05-21")?.approvalNotifiedAt).toBe(alreadyNotifiedAt);
    expectIsoTimestamp(stored.get("2026-05-22")?.approvalNotifiedAt);
    expectIsoTimestamp(stored.get("2026-05-28")?.approvalNotifiedAt);
    expect(appearanceWrites).toHaveLength(1);
  });

  it("recovers from a failed notification on retry without rewriting the draft", async () => {
    const { appearanceWrites, db, stored } = makeMockFirestore();
    const notificationError = new DraftApprovalNotificationError({
      editionId: "2026-05-28",
      kind: "provider",
      message: "provider down",
    });
    const { calls, notifier, setFailure } = makeFakeNotifier({ failWith: notificationError });
    const sink = createNewsletterSink(db, notifier);

    const first = await Effect.runPromise(
      Effect.either(
        sink.write([makeEdition({ intro: "First write" })], {
          params: {},
          pipelineName: "newsletter",
          runId: "run-retry-1",
        }),
      ),
    );
    expect(first._tag).toBe("Left");
    expect(stored.get("2026-05-28")?.intro).toBe("First write");
    expect(stored.get("2026-05-28")?.approvalNotifiedAt).toBeUndefined();

    setFailure(undefined);
    const second = await Effect.runPromise(
      sink.write([makeEdition({
        intro: "Second write",
        sections: [
          {
            category: "news",
            emoji: "📰",
            stories: [
              {
                blurb: "Story A",
                headline: "Headline A",
                sources: [{ label: "PokéBeach", title: "A", url: "https://example.com/a" }],
              },
              {
                blurb: "Story B",
                headline: "Headline B",
                sources: [{ label: "PokéBeach", title: "B", url: "https://example.com/b" }],
              },
            ],
          },
          {
            category: "strategy",
            emoji: "🎯",
            stories: [
              {
                blurb: "Story C",
                headline: "Headline C",
                sources: [{ label: "PokéBeach", title: "C", url: "https://example.com/c" }],
              },
            ],
          },
        ],
      })], {
        params: {},
        pipelineName: "newsletter",
        runId: "run-retry-2",
      }),
    );

    expect(second.documentsWritten).toBe(0);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.id).toBe("2026-05-28");
    expect(calls[1]?.sections).toHaveLength(1);
    expect(calls[1]?.sections[0]?.stories).toHaveLength(1);
    expect(stored.get("2026-05-28")?.intro).toBe("First write");
    expectIsoTimestamp(stored.get("2026-05-28")?.approvalNotifiedAt);
    expect(appearanceWrites).toHaveLength(1);
  });

  it("re-attempts when the stored approvalNotifiedAt is malformed", async () => {
    for (const malformed of [
      "not-a-date",
      "2026-12-24",
      "2026-12-24T14:05:00",
      "2026-02-30T05:00:00.000Z",
    ]) {
      const { db, stored } = makeMockFirestore({
        existing: {
          "2026-05-28": {
            approvalNotificationEligible: true,
            approvalNotifiedAt: malformed,
            id: "2026-05-28",
            intro: "Existing draft",
            sections: [],
            status: "draft",
          },
        },
      });
      const { calls, notifier } = makeFakeNotifier();
      const sink = createNewsletterSink(db, notifier);

      const result = await Effect.runPromise(
        sink.write([makeEdition()], {
          params: {},
          pipelineName: "newsletter",
          runId: `run-malformed-marker-${malformed}`,
        }),
      );

      expect(result.documentsWritten).toBe(0);
      expect(calls).toHaveLength(1);
      expectIsoTimestamp(stored.get("2026-05-28")?.approvalNotifiedAt);
    }
  });

  it("fails explicitly when an unnotified stored draft has malformed sections", async () => {
    const { db, stored } = makeMockFirestore({
      existing: {
        "2026-05-28": {
          approvalNotificationEligible: true,
          id: "2026-05-28",
          intro: "Existing draft",
          sections: "broken",
          status: "draft",
        },
      },
    });
    const { calls, notifier } = makeFakeNotifier();
    const sink = createNewsletterSink(db, notifier);

    const result = await Effect.runPromise(
      Effect.either(
        sink.write([makeEdition()], {
          params: {},
          pipelineName: "newsletter",
          runId: "run-malformed-sections",
        }),
      ),
    );

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left._tag).toBe("SinkWriteError");
      if (result.left._tag === "SinkWriteError") {
        expect(result.left.message).toContain("malformed sections");
      }
    }
    expect(calls).toHaveLength(0);
    expect(stored.get("2026-05-28")?.approvalNotifiedAt).toBeUndefined();
  });

  it("does not mark a draft notified when the notifier is disabled", async () => {
    const { db, stored } = makeMockFirestore();
    const sink = createNewsletterSink(db, DisabledDraftApprovalNotifier);

    const result = await Effect.runPromise(
      sink.write([makeEdition()], {
        params: {},
        pipelineName: "newsletter",
        runId: "run-disabled-notifier",
      }),
    );

    expect(result.documentsWritten).toBe(1);
    expect(stored.get("2026-05-28")?.approvalNotifiedAt).toBeUndefined();
    expect(stored.get("2026-05-28")?.approvalNotificationEligible).toBe(true);
  });

  it("skips existing manual curate drafts without the scheduled eligibility marker", async () => {
    const { db, stored } = makeMockFirestore({
      existing: {
        "2026-05-28": {
          id: "2026-05-28",
          intro: "Manual curate draft",
          sections: [],
          status: "draft",
        },
      },
    });
    const { calls, notifier } = makeFakeNotifier();
    const sink = createNewsletterSink(db, notifier);

    const result = await Effect.runPromise(
      sink.write([makeEdition()], {
        params: {},
        pipelineName: "newsletter",
        runId: "run-manual-draft",
      }),
    );

    expect(result.documentsWritten).toBe(0);
    expect(calls).toHaveLength(0);
    expect(stored.get("2026-05-28")?.approvalNotifiedAt).toBeUndefined();
  });

  it("leaves old drafts outside the current run untouched", async () => {
    const { db, stored } = makeMockFirestore({
      existing: {
        "2026-01-01": {
          id: "2026-01-01",
          intro: "Old draft",
          sections: [],
          status: "draft",
        },
      },
    });
    const { calls, notifier } = makeFakeNotifier();
    const sink = createNewsletterSink(db, notifier);

    const result = await Effect.runPromise(
      sink.write([makeEdition({ id: "2026-05-28" })], {
        params: {},
        pipelineName: "newsletter",
        runId: "run-old-unrelated",
      }),
    );

    expect(result.documentsWritten).toBe(1);
    expect(calls.map((edition) => edition.id)).toEqual(["2026-05-28"]);
    expect(stored.get("2026-01-01")?.approvalNotifiedAt).toBeUndefined();
    expectIsoTimestamp(stored.get("2026-05-28")?.approvalNotifiedAt);
  });
});
