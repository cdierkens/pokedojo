import type { SourceRunHealthSnapshot } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { classifySourceHealth, classifySourceOutput } from "./ingest-health.js";

const NOW = new Date("2026-12-22T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * DAY_MS);

const run = (overrides: Partial<SourceRunHealthSnapshot> = {}): SourceRunHealthSnapshot => ({
  completedAt: daysAgo(1),
  itemsProcessed: 0,
  startedAt: daysAgo(1),
  status: "completed",
  ...overrides,
});

describe("classifySourceOutput", () => {
  it("uses rowsWritten when present, including runs that processed units but wrote zero rows", () => {
    const zeroRowRuns = [1, 2, 3].map((days) =>
      run({
        completedAt: daysAgo(days),
        itemsProcessed: 5,
        rowsWritten: 0,
        startedAt: new Date(daysAgo(days).getTime() - 60_000),
      }),
    );
    expect(classifySourceOutput({
      cadence: "daily",
      now: NOW,
      outputCadence: "daily",
      outputPolicy: "required",
      recentRuns: zeroRowRuns,
    }).state).toBe("zero-output");

    const writingRuns = [1, 2, 3].map((days) =>
      run({
        completedAt: daysAgo(days),
        itemsProcessed: 5,
        rowsWritten: 3,
        startedAt: new Date(daysAgo(days).getTime() - 60_000),
      }),
    );
    const output = classifySourceOutput({
      cadence: "daily",
      now: NOW,
      outputCadence: "daily",
      outputPolicy: "required",
      recentRuns: writingRuns,
    });
    expect(output.state).toBe("healthy");
    expect(output.consecutiveZeroRuns).toBe(0);
    expect(output.lastOutputAt).toBe(daysAgo(1).toISOString());
  });

  it("falls back to itemsProcessed for legacy runs without rowsWritten", () => {
    const legacyZeroRuns = [1, 2, 3].map((days) =>
      run({
        completedAt: daysAgo(days),
        itemsProcessed: 0,
        startedAt: new Date(daysAgo(days).getTime() - 60_000),
      }),
    );
    expect(classifySourceOutput({
      cadence: "daily",
      now: NOW,
      outputCadence: "daily",
      outputPolicy: "required",
      recentRuns: legacyZeroRuns,
    }).state).toBe("zero-output");

    const legacyOutputRun = run({
      completedAt: daysAgo(1),
      itemsProcessed: 4,
      startedAt: new Date(daysAgo(1).getTime() - 60_000),
    });
    expect(classifySourceOutput({
      cadence: "daily",
      now: NOW,
      outputCadence: "daily",
      outputPolicy: "required",
      recentRuns: [legacyOutputRun],
    }).state).toBe("healthy");
  });

  it("reports quiet for intentionally quiet sources with stale output, and healthy when fresh", () => {
    const fresh = run({ completedAt: daysAgo(1), rowsWritten: 2 });
    expect(classifySourceOutput({
      cadence: "daily",
      now: NOW,
      outputCadence: "daily",
      outputPolicy: "quiet",
      recentRuns: [fresh],
    }).state).toBe("healthy");

    const stale = run({ completedAt: daysAgo(5), rowsWritten: 2 });
    expect(classifySourceOutput({
      cadence: "daily",
      now: NOW,
      outputCadence: "daily",
      outputPolicy: "quiet",
      recentRuns: [stale, run({ completedAt: daysAgo(1), rowsWritten: 0 })],
    }).state).toBe("quiet");
  });

  it("returns unknown when there are no completed runs", () => {
    const output = classifySourceOutput({
      cadence: "daily",
      now: NOW,
      outputCadence: "daily",
      outputPolicy: "required",
      recentRuns: [run({ status: "failed" }), run({ status: "running" })],
    });
    expect(output).toEqual({ consecutiveZeroRuns: 0, lastOutputAt: null, state: "unknown" });
  });

  it("uses weekly thresholds for weekly output sources", () => {
    const recentOutput = run({
      completedAt: daysAgo(5),
      rowsWritten: 1,
      startedAt: new Date(daysAgo(5).getTime() - 60_000),
    });
    const oneZeroRun = [recentOutput, run({ completedAt: daysAgo(2), rowsWritten: 0 })];
    expect(classifySourceOutput({
      cadence: "daily",
      now: NOW,
      outputCadence: "weekly",
      outputPolicy: "required",
      recentRuns: oneZeroRun,
    }).state).toBe("healthy");

    const staleOutput = run({
      completedAt: daysAgo(15),
      rowsWritten: 1,
      startedAt: new Date(daysAgo(15).getTime() - 60_000),
    });
    expect(classifySourceOutput({
      cadence: "daily",
      now: NOW,
      outputCadence: "weekly",
      outputPolicy: "required",
      recentRuns: [staleOutput, run({ completedAt: daysAgo(1), rowsWritten: 0 })],
    }).state).toBe("zero-output");
  });

  it("counts completed_with_errors runs with rowsWritten as output", () => {
    const erroredButWritten = run({
      completedAt: daysAgo(1),
      itemsProcessed: 2,
      rowsWritten: 1,
      status: "completed_with_errors",
    });
    const output = classifySourceOutput({
      cadence: "daily",
      now: NOW,
      outputCadence: "daily",
      outputPolicy: "required",
      recentRuns: [erroredButWritten],
    });
    expect(output.state).toBe("healthy");
    expect(output.lastOutputAt).toBe(daysAgo(1).toISOString());
  });
});

describe("classifySourceHealth", () => {
  it("uses run cadence for staleness and preserves failure precedence", () => {
    const weekly = classifySourceHealth({
      activeRun: null,
      lastRun: run({ completedAt: daysAgo(5), rowsWritten: 1 }),
      now: NOW,
      recentRuns: [run({ completedAt: daysAgo(5), rowsWritten: 1 })],
      source: "limitless-meta",
    });
    expect(weekly.health).toBe("healthy");

    const failing = classifySourceHealth({
      activeRun: null,
      lastRun: run({ status: "failed" }),
      now: NOW,
      recentRuns: [],
      source: "pokebeach-articles",
    });
    expect(failing.health).toBe("failing");
  });

  it("gives youtube-vods a weekly output window instead of a 3-run daily alert", () => {
    const zeroRuns = (count: number) =>
      Array.from({ length: count }, (_, i) =>
        run({
          completedAt: daysAgo(i + 1),
          rowsWritten: 0,
          startedAt: new Date(daysAgo(i + 1).getTime() - 60_000),
        }),
      );
    const statusFor = (recentRuns: ReturnType<typeof zeroRuns>) =>
      classifySourceHealth({
        activeRun: null,
        lastRun: recentRuns[0],
        now: NOW,
        recentRuns,
        source: "youtube-vods",
      });

    const three = statusFor(zeroRuns(3));
    expect(three.output.state).toBe("healthy");
    expect(three.output.consecutiveZeroRuns).toBe(3);

    const thirteen = statusFor(zeroRuns(13));
    expect(thirteen.output.state).toBe("healthy");

    const fourteen = statusFor(zeroRuns(14));
    expect(fourteen.output.state).toBe("zero-output");
    expect(fourteen.output.consecutiveZeroRuns).toBe(14);
    expect(fourteen.health).toBe("healthy");
  });
});
