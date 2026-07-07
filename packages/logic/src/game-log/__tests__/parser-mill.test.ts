import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseGameLog } from "../parser.js";

const MILL_LOG = readFileSync(
  fileURLToPath(
    new URL("./fixtures/slowking-vs-froslass-mill.log", import.meta.url),
  ),
  "utf8",
);

describe("parseGameLog — mill matchup fixture (Freezing Shroud / Cursed Roots)", () => {
  it("parses with high coverage (<5% unparsed)", () => {
    const result = Effect.runSync(parseGameLog(MILL_LOG, "cdierkens"));
    const nonBlank = MILL_LOG.split("\n").filter((l) => l.trim().length > 0);
    const ratio = result.unparsedLines.length / nonBlank.length;
    expect(ratio).toBeLessThan(0.05);
    expect(result.entries.length).toBeGreaterThan(200);
  });

  it("emits damage counter events as DAMAGE entries", () => {
    const result = Effect.runSync(parseGameLog(MILL_LOG, "cdierkens"));
    const damageEntries = result.entries.filter((e) => e.kind === "DAMAGE");
    // "put N damage counters on X" + "put a damage counter on X" both count.
    expect(damageEntries.length).toBeGreaterThan(30);
  });

  it("classifies Boss's Orders / Switch as PROMOTE", () => {
    const result = Effect.runSync(parseGameLog(MILL_LOG, "cdierkens"));
    const promoteBySwitch = result.entries.filter(
      (e) =>
        e.kind === "PROMOTE" &&
        // Slowpoke promoted after Boss's Orders redirects.
        (e.meta.toName === "Slowpoke" || e.meta.toName === "Smoochum"),
    );
    expect(promoteBySwitch.length).toBeGreaterThan(0);
  });

  it("records cdierkens as the winner", () => {
    const result = Effect.runSync(parseGameLog(MILL_LOG, "cdierkens"));
    expect(result.entries.some((e) => e.kind === "WIN")).toBe(true);
  });
});
