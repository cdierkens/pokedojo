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

  it("populates unparsedLines with every non-blank line until parsers are wired in", () => {
    const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    const nonBlank = SAMPLE_LOG.split("\n").filter((l) => l.trim().length > 0);
    expect(result.unparsedLines.length).toBe(nonBlank.length);
  });
});
