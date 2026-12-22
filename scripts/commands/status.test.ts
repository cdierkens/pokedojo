import { describe, expect, it } from "vitest";

import { formatTable } from "./status.js";

describe("status table", () => {
  it("shows output state and last-output age for quiet sources", () => {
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
      ],
      summary: { failing: 0, healthy: 1, running: 0, stale: 0, totalSources: 1, zeroOutput: 0 },
    });

    const row = output.split("\n").find((line) => line.startsWith("tcgdex"));
    expect(row).toBeDefined();
    expect(row).toContain("quiet");
    expect(row).toContain("5d ago");
  });
});
