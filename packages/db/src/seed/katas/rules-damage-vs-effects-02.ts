import type { Kata } from "@pokedojo/types";

import type { SeedEntry } from "../types.js";

export const rulesDamageVsEffects02: SeedEntry<Kata> = {
  collection: "katas",
  data: {
    beltSlug: "meta-awareness",
    content: {
      questionPool: [
        {
          cardRefs: [],
          explanation:
            "Weakness and Resistance only apply to damage from ATTACKS. Damage from Special Conditions, Abilities, and Trainer effects does not check Weakness or Resistance.",
          id: "q1",
          isTrue: true,
          statement: "Weakness and Resistance apply only to damage from attacks, not damage from Special Conditions or Abilities.",
        },
        {
          cardRefs: [],
          explanation:
            "Weakness and Resistance apply to attack damage regardless of whether the target is Active or Benched. An attack that snipes a Benched Grass-type will still double against Fire Weakness.",
          id: "q2",
          isTrue: true,
          statement: "When an attack does damage to a Benched Pokémon, that Pokémon's Weakness still applies.",
        },
        {
          cardRefs: [],
          explanation:
            "The current damage-calculation order is: (1) base damage, (2) apply Weakness (× 2), (3) apply Resistance (typically −30), (4) apply any other effects (like +20 from an Ability). This order matters for interactions.",
          id: "q3",
          isTrue: true,
          statement: "The damage calculation applies Weakness before Resistance, then applies other modifiers last.",
        },
        {
          cardRefs: [],
          explanation:
            "Multi-Prize Pokémon (ex, V, VMAX, etc.) still take Weakness × 2 damage. There is no rule that Pokémon ex ignore Weakness.",
          id: "q4",
          isTrue: false,
          statement: "Pokémon ex ignore Weakness because they are already worth multiple prizes.",
        },
        {
          cardRefs: [],
          explanation:
            "If an attack text says 'this attack's damage is not affected by Resistance,' only Resistance is ignored. Weakness still doubles the damage normally.",
          id: "q5",
          isTrue: true,
          statement: 'An attack whose text says "this attack\'s damage is not affected by Resistance" still applies Weakness normally.',
        },
      ],
    },
    format: "true-false",
    order: 2,
    passingScore: 0.8,
    questionsPerAttempt: 5,
    slug: "rules-damage-vs-effects-02",
    technique: "rules",
    title: "Weakness & Resistance — when they actually apply",
  },
  id: 'kat_-nA6Uqy14ZwlzC0Wr9ksZ',
};
