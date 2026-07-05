import type { Kata } from "@pokedojo/types";

import type { SeedEntry } from "../types.js";

export const rulesDamageVsEffects04: SeedEntry<Kata> = {
  collection: "katas",
  data: {
    beltSlug: "meta-awareness",
    content: {
      questionPool: [
        {
          cardRefs: [],
          explanation:
            "Between turns, a Poisoned Pokémon has 1 damage counter placed on it (per current rules, unless a card modifies this). Counters are placed — not damage dealt — so Weakness does not apply.",
          id: "q1",
          isTrue: true,
          statement: "Poison damage between turns places damage counters, so Weakness and Resistance do not affect it.",
        },
        {
          cardRefs: [],
          explanation:
            "A Burned Pokémon has 2 damage counters placed on it between turns, then flips a coin: heads removes Burn, tails keeps it. This is standard SV-era behavior.",
          id: "q2",
          isTrue: true,
          statement: "Between turns, a Burned Pokémon has 2 damage counters placed on it, then flips a coin — heads removes Burn.",
        },
        {
          cardRefs: [],
          explanation:
            "Only the Active Pokémon can have Special Conditions like Poisoned, Burned, Paralyzed, Confused, or Asleep. Bench Pokémon cannot be affected by these conditions.",
          id: "q3",
          isTrue: false,
          statement: "A Pokémon on the Bench can still be Poisoned if it was Poisoned before it retreated to the Bench.",
        },
        {
          cardRefs: [],
          explanation:
            "The Pokémon Checkup (between-turns) resolves Special Conditions first (Poison damage → Burn damage/flip → then coin flips for Asleep/Paralyzed to try to recover). KOs from between-turn damage are checked immediately after.",
          id: "q4",
          isTrue: true,
          statement: "A Pokémon can be Knocked Out between turns by damage placed from Poison or Burn.",
        },
        {
          cardRefs: [],
          explanation:
            "A Pokémon can only have one Special Condition of each 'category' at a time, but Poisoned and Burned are both 'Between-Turn' conditions that CAN stack. Both would resolve during between-turns.",
          id: "q5",
          isTrue: true,
          statement: "A Pokémon can be Poisoned and Burned at the same time; both counters are placed during the Pokémon Checkup.",
        },
      ],
    },
    format: "true-false",
    order: 4,
    passingScore: 0.8,
    questionsPerAttempt: 5,
    slug: "rules-damage-vs-effects-04",
    technique: "rules",
    title: "Between-turn damage — Poison, Burn, and Pokémon Checkup",
  },
  id: 'kat_uKX90gLyhMX_nTCdsbzz8',
};
