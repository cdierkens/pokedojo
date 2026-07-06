import type { Kata } from "@pokedojo/types";

import type { SeedEntry } from "../types.js";

export const rulesDamageVsEffects10: SeedEntry<Kata> = {
  collection: "katas",
  data: {
    beltSlug: "meta-awareness",
    content: {
      questionPool: [
        {
          cardRefs: [],
          explanation:
            'When two things could Knock Out simultaneously (e.g., attack damage that KOs the opponent AND recoil that KOs your own attacker), both KOs happen. Both players take prizes based on what was Knocked Out.',
          id: "q1",
          isTrue: true,
          statement: "If your attack Knocks Out the opponent's Active AND your own attacker (via recoil), both players take Prize cards for the KOs.",
        },
        {
          cardRefs: [],
          explanation:
            'If the attacking player would take their final Prize card from a KO AND simultaneously have their own Pokémon KO\'d, the rules assign the win to the player who would take the final prize first. Effectively: recoil-KOing yourself while KOing your opponent for your last prize is still a win.',
          id: "q2",
          isTrue: true,
          statement: "If the attacking player takes their last prize from a KO on the same attack that causes recoil KO on their own Pokémon, the attacking player wins the game.",
        },
        {
          cardRefs: [],
          explanation:
            'Attacks that "discard" or "shuffle" the opponent\'s Pokémon into their deck do not "deal damage" and do not KO in the damage sense — but the Pokémon does leave play. This is different from a Knock Out, so prize cards are not awarded.',
          id: "q3",
          isTrue: false,
          statement: 'An attack that "shuffles your opponent\'s Active Pokémon into their deck" counts as a Knock Out and gives you a Prize card.',
        },
        {
          cardRefs: [],
          explanation:
            "If your Active Pokémon is Knocked Out (or otherwise leaves play), you must choose a new Active from your Bench BEFORE the opponent takes their prize card. This is important for interactions like Boss's Orders on the new Active.",
          id: "q4",
          isTrue: false,
          statement: "When your Active is Knocked Out, the opponent takes their prize card BEFORE you promote a new Active.",
        },
        {
          cardRefs: [],
          explanation:
            "If you have no Pokémon in play at any point (no Active AND no Bench), you lose the game. This can happen from a decking-out-style effect or a big spread attack.",
          id: "q5",
          isTrue: true,
          statement: "If a player has no Pokémon in play (Active or Bench), that player loses the game — regardless of prizes remaining.",
        },
      ],
    },
    format: "true-false",
    order: 10,
    passingScore: 0.8,
    questionsPerAttempt: 5,
    slug: "rules-damage-vs-effects-10",
    technique: "rules",
    title: "Simultaneous KOs, game-ending KOs & new-Active timing",
  },
  id: 'kat_9xyNHGEZCNIxeThx3RmOo',
};
