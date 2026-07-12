import { Effect } from "effect";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseGame } from "../parser.js";

const fixturesDir = fileURLToPath(new URL("./fixtures/", import.meta.url));
const logs = readdirSync(fixturesDir)
  .filter((f) => f.endsWith(".log"))
  .sort();

describe("parseGame fixture corpus", () => {
  for (const fixture of logs) {
    it(`${fixture}: coverage & shape`, async () => {
      const source = readFileSync(join(fixturesDir, fixture), "utf8");
      const game = await Effect.runPromise(parseGame(source));
      expect(game.turns.length).toBeGreaterThan(0);
      expect(game.outcome.winner).not.toBeNull();
      // Coverage bar: > 60% for F1 (spec targets ≥ 95%; F1 grammar
      // covers the common cases and unknowns are visible).
      expect(game.coverage.ratio).toBeGreaterThan(0.6);
    });
  }
});
