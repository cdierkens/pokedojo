import { Effect, Either } from "effect";
import { describe, expect, it } from "vitest";

import { detectPlayers } from "./detect-players.js";
import { parseBattleLog } from "./parse-battle-log.js";

const NORMAL_LOG = `Setup
Izunzun chose tails for the opening coin flip.
cdierkens won the coin toss.
cdierkens decided to go first.
Izunzun drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
   • Dipplin, Applin, Ultra Ball, Boss's Orders, Festival Grounds, Buddy-Buddy Poffin, Festival Grounds
Izunzun took a mulligan.
- Cards revealed from Mulligan 1
   • Poké Pad, Buddy-Buddy Poffin, Team Rocket's Petrel, Basic Darkness Energy, Spikemuth Gym, Rare Candy, Special Red Card
cdierkens drew 1 more card because Izunzun took at least 1 mulligan.
- cdierkens drew Secret Box.
Izunzun played Munkidori to the Active Spot.
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew Lillie's Determination.
cdierkens ended their turn.

Izunzun's Turn
Izunzun drew a card.
Izunzun ended their turn.
`;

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

const SINGLE_PLAYER_LOG = `Setup
cdierkens chose tails for the opening coin flip.
cdierkens decided to go first.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
   • Dipplin, Applin, Ultra Ball, Boss's Orders, Festival Grounds, Buddy-Buddy Poffin, Festival Grounds
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew Lillie's Determination.
cdierkens ended their turn.
`;

describe("detectPlayers", () => {
  it("identifies local player from the opening-hand reveal", () => {
    const parsed = Effect.runSync(parseBattleLog(NORMAL_LOG));
    const result = detectPlayers(parsed);
    expect(Either.isRight(result)).toBe(true);
    if (Either.isRight(result)) {
      expect(result.right).toEqual({
        localPlayerName: "cdierkens",
        opponentName: "Izunzun",
      });
    }
  });

  it("returns ambiguous when two players are present but no local hand is revealed", () => {
    const parsed = Effect.runSync(parseBattleLog(AMBIGUOUS_LOG));
    const result = detectPlayers(parsed);
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) {
      expect(result.left.reason).toBe("ambiguous");
    }
  });

  it("returns single-player when only one player name is present", () => {
    const parsed = Effect.runSync(parseBattleLog(SINGLE_PLAYER_LOG));
    const result = detectPlayers(parsed);
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) {
      expect(result.left.reason).toBe("single-player");
    }
  });

  it("returns no-players-found for an empty parsed log", () => {
    const result = detectPlayers({ phases: [] });
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) {
      expect(result.left.reason).toBe("no-players-found");
    }
  });
});
