import type { Kata } from "@pokedojo/types";

import type { SeedEntry } from "../types.js";

export const rulesDamageVsEffects08: SeedEntry<Kata> = {
  collection: "katas",
  data: {
    beltSlug: "meta-awareness",
    content: {
      questionPool: [
        {
          cardRefs: [],
          explanation:
            "When an ability says 'damage counters are healed' or 'heal 30 damage,' it removes 3 damage counters. Healing is measured in HP but implemented as counter removal.",
          id: "q1",
          isTrue: true,
          statement: 'When an effect says "heal 30 damage from this Pokémon," it removes 3 damage counters.',
        },
        {
          cardRefs: [],
          explanation:
            "You cannot heal beyond zero damage counters. Any excess healing is simply lost.",
          id: "q2",
          isTrue: true,
          statement: "If a Pokémon with 2 damage counters is healed by 40 damage, only 2 counters are removed — the extra healing is wasted.",
        },
        {
          cardRefs: [],
          explanation:
            "Healing removes damage counters that are already on the Pokémon. It does not modify the HP number printed on the card or reduce incoming damage.",
          id: "q3",
          isTrue: false,
          statement: "Healing effects increase a Pokémon's maximum HP for the rest of the turn.",
        },
        {
          cardRefs: [],
          explanation:
            "Evolution removes all damage counters, Special Conditions, and other effects on the Pokémon in most old formats — but under current rules, EVOLUTION KEEPS DAMAGE COUNTERS. Only Special Conditions and 'until end of turn' effects are removed.",
          id: "q4",
          isTrue: false,
          statement: "Evolving a Pokémon removes all damage counters on it.",
        },
        {
          cardRefs: [],
          explanation:
            "Evolving DOES remove all Special Conditions (Asleep, Confused, Paralyzed, Poisoned, Burned) from the evolving Pokémon. It's one of the classic ways to cure conditions without retreating.",
          id: "q5",
          isTrue: true,
          statement: "Evolving a Pokémon removes all Special Conditions from it.",
        },
      ],
    },
    format: "true-false",
    order: 8,
    passingScore: 0.8,
    questionsPerAttempt: 5,
    slug: "rules-damage-vs-effects-08",
    technique: "rules",
    title: "Healing, evolution & damage counter persistence",
  },
  id: 'kat_NytkGYAHsLG8rDbvz6hgo',
};
