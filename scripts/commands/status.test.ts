import { describe, expect, it } from "vitest";

import { formatTable } from "./status.js";

describe("status table", () => {
  it("shows output state and last-output age for quiet and zero-output sources", () => {
    const lastOutputAt = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000 - 60_000).toISOString();
    const output = formatTable({
      sources: [
        {
          activeRun: null,
          health: "healthy",
          lastRun: {
            completedAt: new Date().toISOString(),
            durationMs: 2000,
            errors: [],
            id: "tcgdex-1",
            itemsFailed: 0,
            itemsProcessed: 0,
            startedAt: new Date(Date.now() - 2000).toISOString(),
            status: "completed",
          },
          output: { consecutiveZeroRuns: 5, lastOutputAt, state: "quiet" },
          source: "tcgdex",
        },
        {
          activeRun: null,
          health: "healthy",
          lastRun: {
            completedAt: new Date().toISOString(),
            durationMs: 1000,
            errors: [],
            id: "reddit-posts-1",
            itemsFailed: 0,
            itemsProcessed: 5,
            startedAt: new Date(Date.now() - 1000).toISOString(),
            status: "completed",
          },
          output: { consecutiveZeroRuns: 3, lastOutputAt: null, state: "zero-output" },
          source: "reddit-posts",
        },
      ],
      summary: { failing: 0, healthy: 2, running: 0, stale: 0, totalSources: 2, zeroOutput: 1 },
    });

    const tcgdexRow = output.split("\n").find((line) => line.startsWith("tcgdex"));
    expect(tcgdexRow).toBeDefined();
    expect(tcgdexRow).toContain("quiet");
    expect(tcgdexRow).toContain("5d ago");

    const redditRow = output.split("\n").find((line) => line.startsWith("reddit-posts"));
    expect(redditRow).toBeDefined();
    expect(redditRow).toContain("zero-output");
    expect(redditRow).toContain("none recent");
  });
});
