import { FirestoreClient } from "@pokedojo/db";
import { Cause, Effect, Option } from "effect";
import { describe, expect, it, vi } from "vitest";

import {
  countCreatorAppearances,
  CurateFirestoreLive,
  parseDateFlag,
  parseDaysFlag,
  resolveQueryWindow,
} from "./curate-newsletter.js";

const firestoreConstructions = vi.hoisted(() => {
  const records: { readonly args: readonly unknown[]; readonly instance: unknown }[] = [];
  return records;
});

vi.mock("@google-cloud/firestore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@google-cloud/firestore")>();
  class RecordingFirestore extends actual.Firestore {
    constructor(...args: ConstructorParameters<typeof actual.Firestore>) {
      super(...args);
      firestoreConstructions.push({ args, instance: this });
    }
  }
  return { ...actual, Firestore: RecordingFirestore };
});

describe("parseDateFlag", () => {
  it("parses --date as a UTC date", async () => {
    const parsed = await Effect.runPromise(
      parseDateFlag(["--date", "2026-05-28"]),
    );

    expect(parsed?.toISOString()).toBe("2026-05-28T00:00:00.000Z");
  });

  it("returns undefined when --date is absent", async () => {
    const parsed = await Effect.runPromise(parseDateFlag([]));
    expect(parsed).toBeUndefined();
  });

  it("fails when --date value is invalid", async () => {
    const exit = await Effect.runPromiseExit(parseDateFlag(["--date", "bad-date"]));
    expect(exit._tag).toBe("Failure");
    if (exit._tag === "Failure") {
      const cause = Cause.failureOption(exit.cause);
      expect(Option.isSome(cause)).toBe(true);
      if (Option.isSome(cause)) {
        expect(cause.value._tag).toBe("DateFlagError");
        expect(cause.value.message).toBe("Invalid --date value: bad-date");
      }
    }
  });

  it("fails when --date has no value", async () => {
    const exit = await Effect.runPromiseExit(parseDateFlag(["--date"]));
    expect(exit._tag).toBe("Failure");
    if (exit._tag === "Failure") {
      const cause = Cause.failureOption(exit.cause);
      expect(Option.isSome(cause)).toBe(true);
      if (Option.isSome(cause)) {
        expect(cause.value._tag).toBe("DateFlagError");
        expect(cause.value.message).toBe("Invalid --date value: ");
      }
    }
  });
});

describe("parseDaysFlag", () => {
  it("returns 7 when --days is absent", async () => {
    const days = await Effect.runPromise(parseDaysFlag([]));
    expect(days).toBe(7);
  });

  it("parses --days as an integer", async () => {
    const days = await Effect.runPromise(parseDaysFlag(["--days", "14"]));
    expect(days).toBe(14);
  });

  it("fails when --days value is invalid", async () => {
    const exit = await Effect.runPromiseExit(parseDaysFlag(["--days", "nope"]));
    expect(exit._tag).toBe("Failure");
    if (exit._tag === "Failure") {
      const cause = Cause.failureOption(exit.cause);
      expect(Option.isSome(cause)).toBe(true);
      if (Option.isSome(cause)) {
        expect(cause.value.message).toBe("Invalid --days value: nope");
      }
    }
  });
});

describe("resolveQueryWindow", () => {
  it("returns a bounded rerun window when a date is provided", () => {
    const window = resolveQueryWindow(
      new Date("2026-05-28T00:00:00.000Z"),
      new Date("2026-06-02T12:00:00.000Z"),
    );

    expect(window.editionDate).toBe("2026-05-28");
    expect(window.since.toISOString()).toBe("2026-05-21T00:00:00.000Z");
    expect(window.until?.toISOString()).toBe("2026-05-29T00:00:00.000Z");
  });

  it("returns an open window when no date is provided", () => {
    const now = new Date("2026-06-02T12:00:00.000Z");
    const window = resolveQueryWindow(undefined, now);

    expect(window.editionDate).toBe("2026-06-02");
    expect(window.since.toISOString()).toBe("2026-05-26T12:00:00.000Z");
    expect(window.until).toBeUndefined();
  });

  it("honors a custom lookback window", () => {
    const now = new Date("2026-06-02T12:00:00.000Z");
    const window = resolveQueryWindow(undefined, now, 14);

    expect(window.since.toISOString()).toBe("2026-05-19T12:00:00.000Z");
    expect(window.until).toBeUndefined();
  });
});

describe("CurateFirestoreLive", () => {
  it("provides implicit SDK Firestore project resolution", async () => {
    const client = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* FirestoreClient;
      }).pipe(Effect.provide(CurateFirestoreLive)),
    );

    const construction = firestoreConstructions.find((entry) => entry.instance === client.db);
    expect(construction).toBeDefined();
    expect(construction?.args).toHaveLength(0);
  });
});

describe("countCreatorAppearances", () => {
  it("aggregates source labels across the whole edition", () => {
    const counts = countCreatorAppearances({
      sections: [
        {
          category: "strategy",
          emoji: "🎯",
          stories: [
            {
              blurb: "Story 1",
              headline: "Headline 1",
              sources: [
                { label: "TrickyGym (YouTube)", title: "Guide", url: "https://youtube.com/watch?v=1" },
                { label: "PokéBeach", title: "Recap", url: "https://pokebeach.com/recap" },
              ],
            },
            {
              blurb: "Story 2",
              headline: "Headline 2",
              sources: [
                { label: "TrickyGym (YouTube)", title: "Another Guide", url: "https://youtube.com/watch?v=2" },
              ],
            },
          ],
        },
      ],
    });

    expect(counts).toEqual([
      { creatorId: "TrickyGym (YouTube)", storyCount: 2 },
      { creatorId: "PokéBeach", storyCount: 1 },
    ]);
  });

  it("returns empty array for edition with no sources", () => {
    const counts = countCreatorAppearances({
      sections: [
        {
          category: "news",
          emoji: "📰",
          stories: [{ blurb: "Test", headline: "Test", sources: [] }],
        },
      ],
    });

    expect(counts).toEqual([]);
  });
});
