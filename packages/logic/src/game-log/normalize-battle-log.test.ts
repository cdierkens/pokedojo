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

const same = (a: string, b: string): void => expect(normalizeBattleLog(a)).toBe(normalizeBattleLog(b));
const differ = (a: string, b: string): void => expect(normalizeBattleLog(a)).not.toBe(normalizeBattleLog(b));

describe("normalizeBattleLog", () => {
  it("treats CRLF and LF line endings the same", () => {
    same("Setup\r\nA drew a card.\r\n", "Setup\nA drew a card.\n");
  });

  it("strips trailing spaces and tabs from every line", () => {
    same("Setup  \nA drew a card.\t \n", "Setup\nA drew a card.");
  });

  it("drops blank and whitespace-only lines", () => {
    same("\n\nSetup\n\n   \nA's Turn\n\t\nA drew a card.\n\n", "Setup\nA's Turn\nA drew a card.");
  });

  it("ignores leading whitespace on a main line, as the parser trims it", () => {
    same("Setup\n  A drew a card.", "Setup\nA drew a card.");
  });

  it("ignores extra spaces after a sub-entry prefix", () => {
    same("A drew 7 cards.\n-   7 drawn cards.", "A drew 7 cards.\n- 7 drawn cards.");
  });

  it("does not collide a padded main line with a sub-entry", () => {
    differ("A drew 7 cards.\n - x", "A drew 7 cards.\n- x");
  });

  it("keeps sub-string content after the bullet prefix untrimmed", () => {
    differ("- 7 drawn cards.\n   • a", "- 7 drawn cards.\n   •  a");
  });

  it("does not collide a sub-string with a main line of the same text", () => {
    differ("Setup\n   • a", "Setup\na");
  });

  it.each(FIXTURE_NAMES)("normalises CRLF/padded %s like the original, and both parse identically", (name) => {
    const raw = load(name);
    const variant = raw
      .split("\n")
      .map((line) => (line.startsWith("- ") || line.startsWith("   • ") || line === "" ? line : `  ${line}`) + " \t")
      .join("\r\n");
    expect(normalizeBattleLog(variant)).toBe(normalizeBattleLog(raw));
    expect(Effect.runSync(parseBattleLog(variant))).toEqual(Effect.runSync(parseBattleLog(raw)));
  });
});
