import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseGameLog } from "../parser.js";

const SAMPLE_LOG = readFileSync(
  fileURLToPath(new URL("./fixtures/slowking-vs-beedrill.log", import.meta.url)),
  "utf8",
);

describe("parseGameLog — skeleton", () => {
  it("returns a ParsedGameLog value for a real log", () => {
    const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    expect(result).toBeDefined();
    expect(result.entries).toBeInstanceOf(Array);
    expect(result.unparsedLines).toBeInstanceOf(Array);
  });

  it("records the self handle on the result", () => {
    const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    expect(result.selfHandle).toBe("cdierkens");
  });

  it("returns raw source unchanged", () => {
    const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    expect(result.source).toBe(SAMPLE_LOG);
  });

  it("parses the sample log with high coverage (<5% unparsed)", () => {
    const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    const nonBlank = SAMPLE_LOG.split("\n").filter((l) => l.trim().length > 0);
    const ratio = result.unparsedLines.length / nonBlank.length;
    expect(ratio).toBeLessThan(0.05);
    expect(result.entries.length).toBeGreaterThan(100);
  });

  it("emits key entry kinds from the sample log", () => {
    const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    const kinds = new Set(result.entries.map((e) => e.kind));
    expect(kinds.has("COIN_FLIP")).toBe(true);
    expect(kinds.has("TURN_ORDER_CHOICE")).toBe(true);
    expect(kinds.has("OPENING_HAND_DRAW")).toBe(true);
    expect(kinds.has("TURN_START")).toBe(true);
    expect(kinds.has("ATTACK")).toBe(true);
    expect(kinds.has("KNOCK_OUT")).toBe(true);
    expect(kinds.has("TAKE_PRIZE")).toBe(true);
    expect(kinds.has("WIN")).toBe(true);
  });
});
