import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { normalizeBattleLog } from "./normalize-battle-log.js";
import { parseBattleLog } from "./npm-adapter.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "__tests__", "fixtures");

const FIXTURE_NAMES = [
  "slowking-vs-beedrill.log",
  "slowking-vs-froslass-mill.log",
  "slowking-vs-greninja.log",
  "dipplin-vs-mega-excadrill.log",
];

function load(name: string): string {
  return readFileSync(join(FIXTURES, name), "utf8");
}

describe("normalizeBattleLog", () => {
  it("treats CRLF and LF line endings the same", () => {
    expect(normalizeBattleLog("Setup\r\nA drew a card.\r\n")).toBe(normalizeBattleLog("Setup\nA drew a card.\n"));
    expect(normalizeBattleLog("Setup\r\nA drew a card.\r\n")).toBe("Setup\nA drew a card.");
  });

  it("strips trailing spaces and tabs from every line", () => {
    expect(normalizeBattleLog("Setup  \nA drew a card.\t \n")).toBe("Setup\nA drew a card.");
  });

  it("drops blank and whitespace-only lines", () => {
    expect(normalizeBattleLog("\n\nSetup\n\n   \nA's Turn\n\t\nA drew a card.\n\n")).toBe("Setup\nA's Turn\nA drew a card.");
  });

  it("keeps leading whitespace, which marks sub-entries", () => {
    const raw = "A drew 7 cards for the opening hand.\n- 7 drawn cards.\n   • Slowpoke, Slowking\n";
    expect(normalizeBattleLog(raw)).toBe("A drew 7 cards for the opening hand.\n- 7 drawn cards.\n   • Slowpoke, Slowking");
  });

  it("is idempotent", () => {
    const once = normalizeBattleLog(load("slowking-vs-greninja.log"));
    expect(normalizeBattleLog(once)).toBe(once);
  });

  it.each(FIXTURE_NAMES)("parses %s identically after normalisation, even from CRLF", (name) => {
    const raw = load(name);
    const crlf = raw.replace(/\n/gu, "\r\n");
    const expected = Effect.runSync(parseBattleLog(raw));
    expect(Effect.runSync(parseBattleLog(normalizeBattleLog(raw)))).toEqual(expected);
    expect(Effect.runSync(parseBattleLog(normalizeBattleLog(crlf)))).toEqual(expected);
  });
});
