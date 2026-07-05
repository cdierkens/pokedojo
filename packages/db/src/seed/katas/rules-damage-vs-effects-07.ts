import type { Kata } from "@pokedojo/types";

import type { SeedEntry } from "../types.js";

export const rulesDamageVsEffects07: SeedEntry<Kata> = {
  collection: "katas",
  data: {
    beltSlug: "meta-awareness",
    content: {
      questionPool: [
        {
          cardRefs: [],
          explanation:
            "Modifiers like 'this Pokémon's attacks do +20 damage' apply BEFORE Weakness and Resistance in the damage calculation order.",
          id: "q1",
          isTrue: false,
          statement: "A Stadium that reads 'the attacks of Pokémon in play do +20 damage' adds 20 damage AFTER Weakness has been applied.",
        },
        {
          cardRefs: [],
          explanation:
            "'Do X more damage' effects add to base damage (before Weakness × 2). 'Deals X additional damage' effects can be worded either way — you must read carefully. When in doubt, default to: modifiers → Weakness → Resistance → last-step effects.",
          id: "q2",
          isTrue: true,
          statement: "Attack-boost effects usually add to base damage before Weakness × 2, so the boost also gets doubled.",
        },
        {
          cardRefs: [],
          explanation:
            'When an ability says "damage done by this Pokémon\'s attacks is not affected by any effects on your opponent\'s Active Pokémon," it means Weakness DOES still apply (Weakness is a property of the target, and this effect only ignores separate effects — but note some cards specifically ignore Weakness too).',
          id: "q3",
          isTrue: false,
          statement: '"This attack\'s damage is not affected by any effects on your opponent\'s Active Pokémon" also means Weakness is ignored.',
        },
        {
          cardRefs: [],
          explanation:
            'Effects that reduce damage BY (e.g., "damage done to this Pokémon is reduced by 30") apply AFTER Weakness and Resistance. So the target takes (base × Weakness − Resistance − 30) damage.',
          id: "q4",
          isTrue: true,
          statement: '"Damage done to this Pokémon by attacks is reduced by 30" applies after Weakness and Resistance.',
        },
        {
          cardRefs: [],
          explanation:
            "Weakness only applies to the target's own Weakness type. An attack's type is fixed by the attacking Pokémon (or by any effect changing it), and only the target's Weakness matters.",
          id: "q5",
          isTrue: false,
          statement: "The attacking Pokémon's Weakness affects the damage dealt by its own attacks.",
        },
      ],
    },
    format: "true-false",
    order: 7,
    passingScore: 0.8,
    questionsPerAttempt: 5,
    slug: "rules-damage-vs-effects-07",
    technique: "rules",
    title: "Damage modifier order — boosts, reductions, and calculation",
  },
  id: 'kat_BWmJ9ga_ZtMXiJgkdFqAy',
};
