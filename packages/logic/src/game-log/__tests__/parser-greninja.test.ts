import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseGameLog } from "../parser.js";

const GRENINJA_LOG = readFileSync(
  fileURLToPath(
    new URL("./fixtures/slowking-vs-greninja.log", import.meta.url),
  ),
  "utf8",
);

describe("parseGameLog — Mega Greninja loss fixture", () => {
  it("parses with high coverage (<5% unparsed)", () => {
    const result = Effect.runSync(parseGameLog(GRENINJA_LOG, "cdierkens"));
    const nonBlank = GRENINJA_LOG.split("\n").filter(
      (l) => l.trim().length > 0,
    );
    const ratio = result.unparsedLines.length / nonBlank.length;
    expect(ratio).toBeLessThan(0.05);
  });

  it("classifies the game as an opponent win (emits LOSE)", () => {
    const result = Effect.runSync(parseGameLog(GRENINJA_LOG, "cdierkens"));
    const loseEntries = result.entries.filter((e) => e.kind === "LOSE");
    expect(loseEntries.length).toBeGreaterThan(0);
  });

  it("captures Mortal Shuriken damage-counter attack as DAMAGE (60)", () => {
    const result = Effect.runSync(parseGameLog(GRENINJA_LOG, "cdierkens"));
    const shuriken = result.entries.find(
      (e) => e.kind === "DAMAGE" && e.meta.amount === 60,
    );
    expect(shuriken).toBeDefined();
  });
});
