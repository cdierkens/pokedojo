import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { collectPlayerNames } from "./collect-player-names.js";
import { parseBattleLog } from "./npm-adapter.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "__tests__", "fixtures");

const AMBIGUOUS_LOG = `Setup
Izunzun chose tails for the opening coin flip.
cdierkens won the coin toss.
cdierkens decided to go first.
Izunzun drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
Izunzun played Munkidori to the Active Spot.
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew a card.
cdierkens ended their turn.

Izunzun's Turn
Izunzun drew a card.
Izunzun ended their turn.
`;

describe("collectPlayerNames", () => {
  it("collects both players from a real log, sorted", () => {
    const parsed = Effect.runSync(parseBattleLog(readFileSync(join(FIXTURES, "slowking-vs-greninja.log"), "utf8")));
    expect(collectPlayerNames(parsed)).toEqual(["cdierkens", "Kingofslowbros"]);
  });

  it("collects both players when neither hand was revealed", () => {
    expect(collectPlayerNames(Effect.runSync(parseBattleLog(AMBIGUOUS_LOG)))).toEqual(["cdierkens", "Izunzun"]);
  });
});
