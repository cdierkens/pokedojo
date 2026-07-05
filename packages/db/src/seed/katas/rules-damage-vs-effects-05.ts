import type { Kata } from "@pokedojo/types";

import type { SeedEntry } from "../types.js";

export const rulesDamageVsEffects05: SeedEntry<Kata> = {
  collection: "katas",
  data: {
    beltSlug: "meta-awareness",
    content: {
      questionPool: [
        {
          cardRefs: [],
          explanation:
            "Damage that your attacking Pokémon does to itself (recoil) is not affected by Weakness or Resistance. It is just raw damage as stated on the card.",
          id: "q1",
          isTrue: false,
          statement: "If your attacker takes 30 damage as recoil from its own attack, its Weakness doubles that recoil.",
        },
        {
          cardRefs: [],
          explanation:
            "Recoil damage from your own attack is exactly the number stated on the card, and it can absolutely be enough to Knock Out your own attacker.",
          id: "q2",
          isTrue: true,
          statement: "An attack's recoil damage can Knock Out your own attacking Pokémon.",
        },
        {
          cardRefs: [],
          explanation:
            'Dragapult ex\'s Phantom Dive places damage counters on Bench Pokémon — it does not deal damage. Manaphy\'s Wave Veil only prevents damage from attacks, so it does not stop counter placement.',
          id: "q3",
          isTrue: false,
          statement: "Manaphy's Wave Veil ability prevents Dragapult ex's Phantom Dive from placing damage counters on your Bench.",
        },
        {
          cardRefs: [],
          explanation:
            "Even if your attack Knocks Out the opponent, your attacker still takes any self-damage / recoil listed in the attack text. Recoil resolves as part of the attack.",
          id: "q4",
          isTrue: true,
          statement: "If your attack Knocks Out the opponent's Pokémon and also has recoil damage, you still take the recoil.",
        },
        {
          cardRefs: [],
          explanation:
            'When an effect that places damage counters is stopped by an ability that says "prevent all effects of attacks done to this Pokémon" (like Mew ex\'s Restart), the counters would not be placed. But a simple "prevent damage" ability does not stop counter placement.',
          id: "q5",
          isTrue: true,
          statement: 'An ability that prevents "all effects of attacks done to this Pokémon" DOES stop attacks that would place damage counters on it.',
        },
      ],
    },
    format: "true-false",
    order: 5,
    passingScore: 0.8,
    questionsPerAttempt: 5,
    slug: "rules-damage-vs-effects-05",
    technique: "rules",
    title: "Recoil, self-damage & Phantom Dive-style effects",
  },
  id: 'kat_QkC1P66R5GVauRejew5mO',
};
