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
          active: 'swsh12-123',
          bench: [],
          hand: ['swsh12-456', 'swsh12-789', 'swsh12-101', 'swsh12-102', 'swsh12-103', 'swsh12-104', 'swsh12-105'],
          discard: [],
          prizes: 6,
          deckCount: 53,
        } as BoardState,
        question: 'What do you play first?',
        contextNarrative: 'You open with Ultra Ball, Meowth, and Lillie\'s Determination in your hand. Your opponent has 3 cards in hand and a benched Pokemon.',
        choices: [
          {
            id: 'a',
            choiceText: 'Ultra Ball to search for a supporter',
            isCorrect: true,
            consequenceNarrative: 'You play Ultra Ball, discarding 2 cards to search your deck. You find Lillie\'s Determination and add it to your hand.',
            explanation: 'Opening with search cards lets you find your supporters before committing to plays. Ultra Ball -> Meowth -> Lillie\'s is a classic chain that maximizes your opening hand\'s potential.',
            nextStepId: 'step-2',
          },
          {
            id: 'b',
            choiceText: 'Play the Basic Pokemon and attach Energy',
            isCorrect: false,
            consequenceNarrative: 'You play your Basic Pokemon and attach Energy. Your hand is still cluttered with search cards you can\'t use effectively.',
            explanation: 'Playing your attacker first without setting up your hand is a slow start. You lose the opportunity to chain search cards together.',
            nextStepId: null,
          },
          {
            id: 'c',
            choiceText: 'Meowth to draw cards',
            isCorrect: false,
            consequenceNarrative: 'You play Meowth and draw 2 cards. But you wasted Ultra Ball\'s search opportunity by not using it first.',
            explanation: 'Meowth is great for drawing, but playing it before Ultra Ball wastes the search chain. Ultra Ball first, then Meowth.',
            nextStepId: null,
          },
        ],
      },
      {
        id: 'step-2',
        stepNumber: 2,
        boardState: {
          active: 'swsh12-123',
          bench: [],
          hand: ['swsh12-789', 'swsh12-101', 'swsh12-102', 'swsh12-103', 'swsh12-104'],
          discard: ['swsh12-456', 'swsh12-105'],
          prizes: 6,
          deckCount: 52,
        } as BoardState,
        question: 'You found Lillie\'s Determination. What\'s your next play?',
        contextNarrative: 'Your hand now has two supporters. You need to build your board before committing.',
        choices: [
          {
            id: 'a',
            choiceText: 'Meowth to draw more cards',
            isCorrect: true,
            consequenceNarrative: 'You play Meowth and draw 2 more cards. Your hand is now loaded with options.',
            explanation: 'Building your hand before committing to plays gives you maximum flexibility. You now have the cards you need for a strong turn 2.',
            nextStepId: null,
          },
          {
            id: 'b',
            choiceText: 'Play Lillie\'s Determination immediately',
            isCorrect: false,
            consequenceNarrative: 'You play Lillie\'s Determination, but your hand is thin and you don\'t get maximum value from it.',
            explanation: 'Playing a supporter with a thin hand wastes its potential. Draw more cards first to maximize the supporter\'s impact.',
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
    return { step: firstStep, boardState: firstStep.boardState, steps: data.steps };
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
