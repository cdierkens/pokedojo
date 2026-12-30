import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { ReleaseNoteDocSchema } from "./release-notes-schema.js";

const base = {
  generatedAt: "2026-12-29T12:00:00.000Z",
  id: "v0.19.3",
  notes: ["Deck Builder now checks your list against the current format."],
  range: { from: "v0.19.2", to: "v0.19.3" },
  status: "draft",
};

describe("ReleaseNoteDocSchema", () => {
  it("decodes a draft without publishedAt", async () => {
    const result = await Effect.runPromise(Schema.decodeUnknown(ReleaseNoteDocSchema)(base));
    expect(result.id).toBe("v0.19.3");
    expect(result.publishedAt).toBeUndefined();
  });

  it("decodes a published note with publishedAt", async () => {
    const result = await Effect.runPromise(
      Schema.decodeUnknown(ReleaseNoteDocSchema)({ ...base, publishedAt: "2026-12-29T13:00:00.000Z", status: "published" }),
    );
    expect(result.status).toBe("published");
  });

  it("rejects malformed dates and unknown status", async () => {
    for (const bad of [{ ...base, generatedAt: "2026-12-29" }, { ...base, publishedAt: "not-a-date" }, { ...base, status: "sent" }]) {
      const exit = await Effect.runPromiseExit(Schema.decodeUnknown(ReleaseNoteDocSchema)(bad));
      expect(exit._tag).toBe("Failure");
    }
  });
});
