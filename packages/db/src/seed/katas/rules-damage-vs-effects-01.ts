import type { Kata } from "@pokedojo/types";

import type { SeedEntry } from "../types.js";

export const rulesDamageVsEffects01: SeedEntry<Kata> = {
  collection: "katas",
  data: {
    beltSlug: "meta-awareness",
    content: {
      questionPool: [
        {
          cardRefs: [],
          explanation:
            "Damage counters and damage are different concepts. An effect that 'places damage counters' does not go through the damage step at all — it just puts counters directly on the Pokémon. This distinction is the foundation of most damage-vs-effect rulings.",
          id: "q1",
          isTrue: true,
          statement: 'Placing damage counters is not the same as "dealing damage" in the game rules.',
        },
        {
          cardRefs: [],
          explanation:
            "Each damage counter represents 10 HP of damage. So 12 damage counters = 120 HP removed from the Pokémon's remaining HP.",
          id: "q2",
          isTrue: true,
          statement: "One damage counter represents 10 HP of damage on a Pokémon.",
        },
        {
          cardRefs: [],
          explanation:
            "Weakness and Resistance only apply to damage that is DEALT (i.e., damage that goes through the damage step). Effects that place damage counters bypass Weakness and Resistance entirely.",
          id: "q3",
          isTrue: false,
          statement: "When Weakness applies, an effect that 'places 3 damage counters' becomes 6 damage counters.",
        },
        {
          cardRefs: [],
          explanation:
            "A Pokémon is Knocked Out when the total damage counters on it are equal to or greater than its remaining HP. So yes, placing damage counters absolutely can KO a Pokémon.",
          id: "q4",
          isTrue: true,
          statement: "You can Knock Out a Pokémon by placing damage counters on it, even if no 'damage' was dealt.",
        },
        {
          cardRefs: [],
          explanation:
            "Resistance is a modifier to damage that is dealt. Damage counters placed by an effect are not damage being dealt, so Resistance does not reduce the count.",
          id: "q5",
          isTrue: false,
          statement: "Resistance reduces the number of damage counters placed by effects like 'put 2 damage counters on this Pokémon.'",
        },
      ],
    },
    format: "true-false",
    order: 1,
    passingScore: 0.8,
    questionsPerAttempt: 5,
    slug: "rules-damage-vs-effects-01",
    technique: "rules",
    title: "Damage vs. damage counters — basics",
  },
  id: 'kat_9PLVTEXfDdXx6uMMWwMR4',
};
