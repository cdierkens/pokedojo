import { useLoaderData } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import { ScenarioPlayer } from '~/features/scenario-player/index.js';
import type { BoardState, DecisionScenario, DecisionStep } from '@pokedojo/types';

const scenarioData: Record<string, DecisionScenario> = {
  'opening-hand-analysis': {
    id: 'opening-hand-analysis',
    gymSlug: 'card-chain',
    title: 'Opening Hand Analysis',
    description: 'Learn the optimal opening sequence.',
    steps: [
      {
        id: 'step-1',
        stepNumber: 1,
        boardState: {
          active: 'sv08-001',
          bench: [],
          hand: ['sv04.5-091', 'sv08-005', 'sv08-007', 'sv08-010', 'sv08-015', 'swsh3.5-62'],
          discard: [],
          prizes: 6,
          deckCount: 47,
        } as BoardState,
        opponentBoard: {
          active: 'sv08-010',
          bench: ['sv08-015'],
          hand: [],
          discard: [],
          prizes: 6,
          deckCount: 53,
        } as BoardState,
        opponentHandCount: 6,
        question: 'You go first. After setup, you have 6 cards in hand including Ultra Ball, one Basic Pokemon, and a Supporter. What do you do?',
        contextNarrative: 'You won the coin flip and chose to go first. You put Exeggcute Active and set aside 6 Prize cards. Remember: on your first turn, you cannot attack or play a Supporter card. You can still play Item cards, bench Pokemon, and attach one Energy.',
        choices: [
          {
            id: 'a',
            choiceText: 'Play Ultra Ball (Item) to search for a Pokemon, then bench it',
            isCorrect: true,
            consequenceNarrative: 'You play Ultra Ball, search your deck for a Pokemon, add it to your hand, then discard 2 cards. You now have more options for your bench and future turns.',
            explanation: 'Ultra Ball is an Item card — you can play it on turn 1. It searches your deck for a Pokemon and puts it in your hand, then you discard 2 cards. This thins your hand and finds key Pokemon. Item cards have no per-turn limit, unlike Supporters (1/turn) and Energy (1/turn).',
            nextStepId: 'step-2',
          },
          {
            id: 'b',
            choiceText: 'Play the Supporter card immediately',
            isCorrect: false,
            consequenceNarrative: 'You cannot play a Supporter card on your first turn. The rules state: "The player who goes first cannot play a Supporter card on their first turn." Your turn ends without the Supporter effect.',
            explanation: 'The first player cannot play Supporters on turn 1 (rulebook p.12). This is a fundamental rule that shapes opening strategy. Save the Supporter for turn 2, or if you went second, you could play it immediately.',
            nextStepId: null,
          },
          {
            id: 'c',
            choiceText: 'Attach Energy and attack',
            isCorrect: false,
            consequenceNarrative: 'You attach Energy, but the first player skips the attack step on turn 1. Your turn ends after attaching Energy without dealing any damage.',
            explanation: 'The first player skips the attack step entirely (rulebook p.13). Attaching Energy on turn 1 is fine, but you won\'t get to attack. Consider whether benching Pokemon or playing Items would be more valuable than a single Energy attachment.',
            nextStepId: null,
          },
        ],
      },
      {
        id: 'step-2',
        stepNumber: 2,
        boardState: {
          active: 'sv08-001',
          bench: ['sv08-005'],
          hand: ['sv08-007', 'sv08-010', 'sv08-015'],
          discard: ['sv04.5-091', 'swsh3.5-62', 'sv08-020'],
          prizes: 6,
          deckCount: 46,
        } as BoardState,
        opponentBoard: {
          active: 'sv08-010',
          bench: ['sv08-015', 'sv08-007'],
          hand: [],
          discard: [],
          prizes: 6,
          deckCount: 52,
        } as BoardState,
        opponentHandCount: 5,
        question: 'You used Ultra Ball and benched Scatterbug. It\'s now turn 2. What\'s your priority?',
        contextNarrative: 'Your opponent has set up one Active Pokemon and two on the bench. You have Exeggcute Active, Scatterbug benched, and 3 cards in hand including a Supporter.',
        choices: [
          {
            id: 'a',
            choiceText: 'Play your Supporter card to draw or search',
            isCorrect: true,
            consequenceNarrative: 'You play your Supporter and get the effect you need. Now you can attach Energy and potentially set up an attack for next turn.',
            explanation: 'On turn 2, Supporters are available again. Playing your Supporter first maximizes its impact — you draw/search before committing to Energy attachment. Remember: one Supporter per turn, one Energy per turn, unlimited Items.',
            nextStepId: null,
          },
          {
            id: 'b',
            choiceText: 'Attach Energy first, then play the Supporter',
            isCorrect: false,
            consequenceNarrative: 'You attach Energy, then play your Supporter. The order doesn\'t change the outcome here, but in some cases playing your Supporter first gives you more options for what Energy to attach.',
            explanation: 'While both actions are valid, playing your Supporter first is generally better because it might give you the Energy card you need, or reveal that you don\'t need to attach at all. Turn actions can be done in any order — use that flexibility strategically.',
            nextStepId: null,
          },
        ],
      },
    ],
  },
};

function getSessionId(request: Request): string {
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/pokedojo-session=([^;]+)/);
  if (match) return match[1];
  return crypto.randomUUID();
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const scenarioSlug = params.scenarioSlug!;
  const scenario = scenarioData[scenarioSlug];

  if (!scenario) {
    throw new Response('Scenario not found', { status: 404 });
  }

  const sessionId = getSessionId(request);

  return {
    scenarioSlug,
    sessionId,
    scenario,
    savedSnapshot: null,
  };
}

export default function ScenarioRoute() {
  const { scenarioSlug, sessionId, scenario, savedSnapshot } = useLoaderData<typeof loader>();

  const handleLoadScenario = async (slug: string) => {
    const data = scenarioData[slug];
    const firstStep = data.steps[0];
    const defaultOpponent: BoardState = { active: '', bench: [], hand: [], discard: [], prizes: 6, deckCount: 60 };
    return {
      step: firstStep,
      boardState: firstStep.boardState,
      opponentBoard: firstStep.opponentBoard ?? defaultOpponent,
      opponentHandCount: firstStep.opponentHandCount ?? 3,
      steps: data.steps,
    };
  };

  const handleSaveProgress = async (snapshot: unknown) => {
    try {
      localStorage.setItem(`scenario-progress-${scenarioSlug}`, JSON.stringify(snapshot));
    } catch {
      // localStorage might be unavailable
    }
  };

  return (
    <div className="max-w-6xl mx-auto py-6 px-4">
      <ScenarioPlayer
        scenarioSlug={scenarioSlug}
        sessionId={sessionId}
        savedSnapshot={savedSnapshot}
        onLoadScenario={handleLoadScenario}
        onSaveProgress={handleSaveProgress}
      />
    </div>
  );
}
