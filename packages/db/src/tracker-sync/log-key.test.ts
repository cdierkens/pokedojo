import { normalizeBattleLog } from "@pokedojo/logic";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { battleLogKey } from "./log-key.js";

const LOG = "Setup\ncdierkens drew 7 cards for the opening hand.\n- 7 drawn cards.\n   • Pikachu\n";

describe("battleLogKey", () => {
  it("is the sha256 hex of the normalised log", () => {
    expect(battleLogKey(LOG)).toBe(createHash("sha256").update(normalizeBattleLog(LOG)).digest("hex"));
    expect(battleLogKey(LOG)).toMatch(/^[0-9a-f]{64}$/u);
  });

  it("ignores line endings and trailing whitespace", () => {
    expect(battleLogKey(LOG.replace(/\n/gu, "\r\n"))).toBe(battleLogKey(LOG));
    expect(battleLogKey(`${LOG}\n\n  `)).toBe(battleLogKey(LOG));
  });

  it("gives different logs different keys", () => {
    expect(battleLogKey(`${LOG}Turn 2\n`)).not.toBe(battleLogKey(LOG));
  });
});
