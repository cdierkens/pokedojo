import type { Kata } from "@pokedojo/types";

import type { SeedEntry } from "../types.js";

export const rulesDamageVsEffects06: SeedEntry<Kata> = {
  collection: "katas",
  data: {
    beltSlug: "meta-awareness",
    content: {
      questionPool: [
        {
          cardRefs: [],
          explanation:
            "A Pokémon is Knocked Out when its remaining HP is 0 or less — equivalently, when the number of damage counters on it (×10) is equal to or greater than its remaining HP.",
          id: "q1",
          isTrue: true,
          statement: "A Pokémon is Knocked Out the instant damage counters on it are equal to or exceed its remaining HP.",
        },
        {
          cardRefs: [],
          explanation:
            "Prize cards are taken immediately when a Pokémon is Knocked Out — not at the end of the turn. This matters for prize-count-based effects like Bloodmoon Ursaluna ex's Blood Moon, whose damage output shifts the instant a prize is taken.",
          id: "q2",
          isTrue: true,
          statement: "You take your prize card(s) immediately when you Knock Out an opponent's Pokémon, not at end of turn.",
        },
        {
          cardRefs: [],
          explanation:
            "Multi-Prize Pokémon (Pokémon ex, V, VMAX, VSTAR, GX) give the opponent MORE than one prize when Knocked Out. Standard 1-Prize Pokémon give just one prize.",
          id: "q3",
          isTrue: true,
          statement: "Knocking Out a Pokémon ex gives the opponent 2 Prize cards, not 1.",
        },
        {
          cardRefs: [],
          explanation:
            "If your attack Knocks Out multiple Pokémon at once (e.g., snipe attacks or spread damage), you take prizes for EACH Pokémon Knocked Out.",
          id: "q4",
          isTrue: true,
          statement: "If a single attack Knocks Out both the opposing Active AND a Benched Pokémon, you take prizes for both.",
        },
        {
          cardRefs: [],
          explanation:
            "You can only choose which prize(s) to take when there is a choice to make (like a face-down prize). Once you Knock Out multiple Pokémon in one action, you take prizes for each — you don't leave any behind.",
          id: "q5",
          isTrue: false,
          statement: "If you Knock Out two Pokémon at once, you can choose to take only one prize and leave the other in your Prize pile.",
        },
      ],
    },
    format: "true-false",
    order: 6,
    passingScore: 0.8,
    questionsPerAttempt: 5,
    slug: "rules-damage-vs-effects-06",
    technique: "rules",
    title: "Knock Out timing & prize cards",
  },
  id: 'kat_FSDdne6CdqGEdmh-X5SYj',
};
