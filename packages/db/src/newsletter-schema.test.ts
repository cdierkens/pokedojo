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
});
