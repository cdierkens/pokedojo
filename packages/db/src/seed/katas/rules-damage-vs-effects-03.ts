import type { Kata } from "@pokedojo/types";

import type { SeedEntry } from "../types.js";

export const rulesDamageVsEffects03: SeedEntry<Kata> = {
  collection: "katas",
  data: {
    beltSlug: "meta-awareness",
    content: {
      questionPool: [
        {
          cardRefs: [],
          explanation:
            "Manaphy's Wave Veil ability prevents damage dealt by attacks to your Benched Pokémon. But it only prevents DAMAGE — effects that place damage counters (like Dragapult ex's Phantom Dive) go around Manaphy entirely.",
          id: "q1",
          isTrue: false,
          statement: "Manaphy's Wave Veil prevents both attack damage AND effects that place damage counters on your Bench.",
        },
        {
          cardRefs: [],
          explanation:
            "Manaphy protects the Bench from attack damage, but attacks that specifically 'place damage counters' on Benched Pokémon bypass this protection because they never deal damage.",
          id: "q2",
          isTrue: true,
          statement: 'An attack that reads "put 4 damage counters on 1 of your opponent\'s Benched Pokémon" ignores Manaphy\'s Wave Veil.',
        },
        {
          cardRefs: [],
          explanation:
            "Damage prevention only stops the damage step. Additional attack effects (Special Conditions, discard effects, etc.) still resolve normally.",
          id: "q3",
          isTrue: true,
          statement: 'An ability that "prevents all damage done to this Pokémon by attacks" does NOT prevent the attack\'s additional effects like Poisoned or Paralyzed.',
        },
        {
          cardRefs: [],
          explanation:
            "Damage prevention effects always work per attack. The prevented damage is 0, so calculating Weakness (× 0 = 0) and Resistance changes nothing.",
          id: "q4",
          isTrue: true,
          statement: 'If all damage from an attack is prevented, Weakness cannot cause any damage to "sneak through."',
        },
        {
          cardRefs: [],
          explanation:
            "Only the Active Pokémon can be affected by Special Conditions. Retreating (or being switched) removes all Special Conditions from a Pokémon.",
          id: "q5",
          isTrue: true,
          statement: "Retreating a Poisoned or Burned Pokémon removes those Special Conditions.",
        },
      ],
    },
    format: "true-false",
    order: 3,
    passingScore: 0.8,
    questionsPerAttempt: 5,
    slug: "rules-damage-vs-effects-03",
    technique: "rules",
    title: "Damage prevention & Manaphy-style abilities",
  },
  id: 'kat_X2kQDcGlxuXxRfJwSvJjs',
};
