import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { collectOpponentCardNames, CONFIDENCE_THRESHOLD, detectOpponentArchetype } from "./detect-archetype.js";
import { parseBattleLog } from "./parse-battle-log.js";

const LOG_WITH_OPPONENT_CARDS = `Setup
Izunzun chose tails for the opening coin flip.
cdierkens won the coin toss.
cdierkens decided to go first.
Izunzun drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
   • Dipplin, Applin, Ultra Ball, Boss's Orders, Festival Grounds, Buddy-Buddy Poffin, Festival Grounds
Izunzun played Munkidori to the Active Spot.
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew Lillie's Determination.
cdierkens played Buddy-Buddy Poffin.
- cdierkens drew 2 cards and played them to the Bench.
   • Grookey, Grookey
- cdierkens shuffled their deck.
cdierkens ended their turn.

Izunzun's Turn
Izunzun drew a card.
Izunzun played Secret Box.
- Izunzun discarded 3 cards.
   • Team Rocket's Petrel, Marnie's Grimmsnarl ex, Basic Darkness Energy
- Izunzun drew 4 cards.
   • Buddy-Buddy Poffin, Air Balloon, Lillie's Determination, Spikemuth Gym
- Izunzun shuffled their deck.
Izunzun played Buddy-Buddy Poffin.
- Izunzun drew 2 cards and played them to the Bench.
   • Snorunt, Budew
- Izunzun shuffled their deck.
Izunzun played Spikemuth Gym to the Stadium spot.
Izunzun played Marnie's Impidimp to the Bench.
Izunzun's Budew used Itchy Pollen on cdierkens's Applin for 10 damage.
`;

describe("detectOpponentArchetype", () => {
  it("sorts detections by signature confidence and core-card tiebreaker", () => {
    const detections = detectOpponentArchetype({
      opponentCardNames: new Set([
        "Budew",
        "Marnie's Grimmsnarl ex",
        "Marnie's Impidimp",
        "Munkidori",
        "Snorunt",
      ]),
      profiles: [
        {
          archetype: "grimmsnarl-froslass",
          coreCards: [
            { name: "Marnie's Grimmsnarl ex", weightedInclusion: 0.95 },
            { name: "Munkidori", weightedInclusion: 0.8 },
          ],
          signatureCards: ["Marnie's Grimmsnarl ex", "Marnie's Impidimp", "Snorunt", "Froslass"],
        },
        {
          archetype: "munkidori-box",
          coreCards: [{ name: "Munkidori", weightedInclusion: 0.9 }],
          signatureCards: ["Munkidori", "Budew", "Rare Candy", "Spikemuth Gym"],
        },
      ],
    });

    expect(CONFIDENCE_THRESHOLD).toBe(0.3);
    expect(detections.map((detection) => detection.archetype)).toEqual([
      "grimmsnarl-froslass",
      "munkidori-box",
    ]);
    expect(detections[0]).toEqual({
      archetype: "grimmsnarl-froslass",
      confidence: 0.75,
      matchedSignatureCards: ["Marnie's Grimmsnarl ex", "Marnie's Impidimp", "Snorunt"],
    });
  });

  it("omits profiles below threshold or without signature cards", () => {
    const detections = detectOpponentArchetype({
      opponentCardNames: new Set(["Munkidori"]),
      profiles: [
        { archetype: "empty", coreCards: [], signatureCards: [] },
        {
          archetype: "too-low",
          coreCards: [{ name: "Munkidori", weightedInclusion: 1 }],
          signatureCards: ["Munkidori", "Snorunt", "Froslass", "Rare Candy"],
        },
      ],
    });

    expect(CONFIDENCE_THRESHOLD).toBe(0.3);
    expect(detections).toEqual([]);
  });

  it("collects opponent card names from opponent-attributed template groups and bullet reveals", () => {
    const parsed = Effect.runSync(parseBattleLog(LOG_WITH_OPPONENT_CARDS, { localPlayerName: "cdierkens" }));
    const names = collectOpponentCardNames(parsed, "Izunzun");

    expect([...names].sort()).toEqual([
      "Air Balloon",
      "Basic Darkness Energy",
      "Buddy-Buddy Poffin",
      "Budew",
      "Lillie's Determination",
      "Marnie's Grimmsnarl ex",
      "Marnie's Impidimp",
      "Munkidori",
      "Secret Box",
      "Snorunt",
      "Spikemuth Gym",
      "Team Rocket's Petrel",
    ]);
  });
});
