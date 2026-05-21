import type { DecisionScenario } from '@pokedojo/types';

import type { SeedEntry } from '../types.js';

export const openingHandAnalysis: SeedEntry<DecisionScenario> = {
  collection: 'scenarios',
  data: {
    description: 'Learn the optimal opening sequence.',
    gymSlug: 'card-chain',
    slug: 'opening-hand-analysis',
    steps: [
      {
        boardState: {
          active: 'sv08-001',
          bench: [],
          deckCount: 47,
          discard: [],
          hand: ['sv04.5-091', 'sv08-005', 'sv08-007', 'sv08-010', 'sv08-015', 'swsh3.5-62'],
          prizes: 6,
        },
        choices: [
          {
            choiceText: 'Play Ultra Ball (Item) to search for a Pokemon, then bench it',
            consequenceNarrative: 'You play Ultra Ball, search your deck for a Pokemon, add it to your hand, then discard 2 cards. You now have more options for your bench and future turns.',
            explanation: 'Ultra Ball is an Item card — you can play it on turn 1. It searches your deck for a Pokemon and puts it in your hand, then you discard 2 cards. This thins your hand and finds key Pokemon. Item cards have no per-turn limit, unlike Supporters (1/turn) and Energy (1/turn).',
            id: 'a',
            isCorrect: true,
            nextStepId: 'step-2',
          },
          {
            choiceText: 'Play the Supporter card immediately',
            consequenceNarrative: 'You cannot play a Supporter card on your first turn. The rules state: "The player who goes first cannot play a Supporter card on their first turn." Your turn ends without the Supporter effect.',
            explanation: 'The first player cannot play Supporters on turn 1 (rulebook p.12). This is a fundamental rule that shapes opening strategy. Save the Supporter for turn 2, or if you went second, you could play it immediately.',
            id: 'b',
            isCorrect: false,
            nextStepId: null,
          },
          {
            choiceText: 'Attach Energy and attack',
            consequenceNarrative: 'You attach Energy, but the first player skips the attack step on turn 1. Your turn ends after attaching Energy without dealing any damage.',
            explanation: 'The first player skips the attack step entirely (rulebook p.13). Attaching Energy on turn 1 is fine, but you won\'t get to attack. Consider whether benching Pokemon or playing Items would be more valuable than a single Energy attachment.',
            id: 'c',
            isCorrect: false,
            nextStepId: null,
          },
        ],
        contextNarrative: 'You won the coin flip and chose to go first. You put Exeggcute Active and set aside 6 Prize cards. Remember: on your first turn, you cannot attack or play a Supporter card. You can still play Item cards, bench Pokemon, and attach one Energy.',
        id: 'step-1',
        opponentBoard: {
          active: 'sv08-010',
          bench: ['sv08-015'],
          deckCount: 53,
          discard: [],
          hand: [],
          prizes: 6,
        },
        opponentHandCount: 6,
        question: 'You go first. After setup, you have 6 cards in hand including Ultra Ball, one Basic Pokemon, and a Supporter. What do you do?',
        stepNumber: 1,
      },
    ],
    title: 'Opening Hand Analysis',
  },
  id: 'scn_rsYL4g-k7y6xKx52b-wgU',
};
