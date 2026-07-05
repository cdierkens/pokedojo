import type { Kata } from "@pokedojo/types";

import type { SeedEntry } from "../types.js";

export const rulesDamageVsEffects09: SeedEntry<Kata> = {
  collection: "katas",
  data: {
    beltSlug: "meta-awareness",
    content: {
      questionPool: [
        {
          cardRefs: [],
          explanation:
            'Effects that place damage counters on the Bench (like Dragapult ex\'s "Phantom Dive" placing 6 damage counters on Benched Pokémon) do not deal damage. Weakness and Resistance do not apply.',
          id: "q1",
          isTrue: false,
          statement: 'When an attack "places damage counters on your opponent\'s Benched Pokémon," those counters are doubled for a Benched Pokémon with matching Weakness.',
        },
        {
          cardRefs: [],
          explanation:
            'Attacks that spread damage as actual damage (e.g., "does 30 damage to each of your opponent\'s Benched Pokémon") ARE damage — Weakness and Resistance apply to each Bench Pokémon individually.',
          id: "q2",
          isTrue: true,
          statement: 'An attack that "does 30 damage to each of your opponent\'s Benched Pokémon" checks Weakness for each Bench Pokémon separately.',
        },
        {
          cardRefs: [],
          explanation:
            'The key phrase is exact: "damage" vs "damage counters." Card text is precise about this. Always read the attack text carefully — "does 20 damage" and "puts 2 damage counters" behave very differently.',
          id: "q3",
          isTrue: true,
          statement: 'The exact wording "does X damage" vs "puts X damage counters" is the primary signal for whether Weakness/Resistance apply.',
        },
        {
          cardRefs: [],
          explanation:
            "Spread damage from attacks like Miraidon's Photon Blaster is DAMAGE that hits multiple Pokémon. Each Pokémon calculates Weakness/Resistance independently.",
          id: "q4",
          isTrue: true,
          statement: "Spread damage attacks calculate Weakness independently for the Active and each Bench Pokémon.",
        },
        {
          cardRefs: [],
          explanation:
            'Effects that place damage counters on YOUR OWN Pokémon (e.g., "put 4 damage counters on this Pokémon" for a big attack) also do not check Weakness or Resistance on your own Pokémon.',
          id: "q5",
          isTrue: false,
          statement: 'An attack that "puts 4 damage counters on this Pokémon" applies Weakness to your own attacker if it has one.',
        },
      ],
    },
    format: "true-false",
    order: 9,
    passingScore: 0.8,
    questionsPerAttempt: 5,
    slug: "rules-damage-vs-effects-09",
    technique: "rules",
    title: "Bench damage vs. bench counter placement",
  },
  id: 'kat_aHuGOnrhSYYok1pExQdGS',
};
