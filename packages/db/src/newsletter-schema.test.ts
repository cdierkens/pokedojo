import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { NewsletterEditionDocSchema } from "./newsletter-schema.js";

describe("NewsletterEditionDocSchema", () => {
  const baseEdition = {
    generatedAt: "2026-07-13T12:00:00Z",
    id: "2026-07-13",
    intro: "Test intro.",
    sections: [
      {
        category: "news",
        emoji: "📰",
        stories: [
          {
            blurb: "Test blurb.",
            headline: "Test Headline",
            sources: [{ label: "PokéBeach", title: "Article", url: "https://pokebeach.com/x" }],
          },
        ],
      },
    ],
    status: "draft" as const,
  };

  it("decodes an edition without highlights (backward compat)", async () => {
    const result = await Effect.runPromise(Schema.decodeUnknown(NewsletterEditionDocSchema)(baseEdition));
    expect(result.sections[0].stories[0].highlights).toBeUndefined();
  });

  it("decodes an edition with highlights", async () => {
    const withHighlights = {
      ...baseEdition,
      sections: [{
        ...baseEdition.sections[0],
        stories: [{
          ...baseEdition.sections[0].stories[0],
          highlights: [{ reason: "editor pick", url: "https://pokebeach.com/x" }],
        }],
      }],
    };
    const result = await Effect.runPromise(Schema.decodeUnknown(NewsletterEditionDocSchema)(withHighlights));
    expect(result.sections[0].stories[0].highlights).toHaveLength(1);
    expect(result.sections[0].stories[0].highlights?.[0].url).toBe("https://pokebeach.com/x");
  });

  it("decodes a valid ISO publishedAt timestamp", async () => {
    const result = await Effect.runPromise(
      Schema.decodeUnknown(NewsletterEditionDocSchema)({
        ...baseEdition,
        publishedAt: "2026-12-20T05:00:00.000Z",
      }),
    );
    expect(result.publishedAt).toBe("2026-12-20T05:00:00.000Z");
  });

  it("rejects malformed publishedAt values", async () => {
    for (const publishedAt of ["2026-12-20", "not-a-date", "2026-12-20T05:00:00"]) {
      const exit = await Effect.runPromiseExit(
        Schema.decodeUnknown(NewsletterEditionDocSchema)({ ...baseEdition, publishedAt }),
      );
      expect(exit._tag).toBe("Failure");
    }
  });

  it("rejects impossible calendar dates in publishedAt", async () => {
    for (const publishedAt of [
      "2026-02-30T05:00:00.000Z",
      "2026-04-31T05:00:00.000Z",
      "2026-13-01T05:00:00.000Z",
    ]) {
      const exit = await Effect.runPromiseExit(
        Schema.decodeUnknown(NewsletterEditionDocSchema)({ ...baseEdition, publishedAt }),
      );
      expect(exit._tag).toBe("Failure");
    }
  });

  it("decodes a valid ISO approvalNotifiedAt timestamp", async () => {
    const result = await Effect.runPromise(
      Schema.decodeUnknown(NewsletterEditionDocSchema)({
        ...baseEdition,
        approvalNotifiedAt: "2026-12-24T14:05:00.000Z",
      }),
    );
    expect(result.approvalNotifiedAt).toBe("2026-12-24T14:05:00.000Z");
  });

  it("rejects malformed approvalNotifiedAt values", async () => {
    for (const approvalNotifiedAt of [
      "2026-12-24",
      "not-a-date",
      "2026-12-24T14:05:00",
      "2026-02-30T05:00:00.000Z",
    ]) {
      const exit = await Effect.runPromiseExit(
        Schema.decodeUnknown(NewsletterEditionDocSchema)({ ...baseEdition, approvalNotifiedAt }),
      );
      expect(exit._tag).toBe("Failure");
    }
  });
});
