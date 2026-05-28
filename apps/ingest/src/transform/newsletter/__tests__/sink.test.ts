import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { NewsletterEdition } from "../../../summarize/types.js";

import { createNewsletterSink } from "../sink.js";

// ---------------------------------------------------------------------------
// Mock Firestore
// ---------------------------------------------------------------------------

function makeMockFirestore() {
  const written: Record<string, unknown>[] = [];

  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Minimal mock for unit tests
  const db = {
    collection: () => ({
      doc: (id: string) => ({
        set: async (data: Record<string, unknown>) => {
          written.push({ ...data, _docId: id });
        },
      }),
    }),
  } as unknown as FirebaseFirestore.Firestore;

  return { db, written };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Newsletter Sink", () => {
  it("writes edition to Firestore", async () => {
    const { db, written } = makeMockFirestore();
    const sink = createNewsletterSink(db);

    const edition: NewsletterEdition = {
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
    };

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
      { generatedAt: "2026-05-21T10:00:00Z", id: "2026-05-21", intro: "Week 1", sections: [] },
      { generatedAt: "2026-05-28T10:00:00Z", id: "2026-05-28", intro: "Week 2", sections: [] },
    ];

    const result = await Effect.runPromise(
      sink.write(editions, { params: {}, pipelineName: "newsletter", runId: "run-2" }),
    );

    expect(result.documentsWritten).toBe(2);
    expect(written).toHaveLength(2);
  });
});
