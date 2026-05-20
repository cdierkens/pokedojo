import { useLoaderData } from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { Effect, Exit, Cause } from 'effect';
import { ScenarioQueriesLive, ScenarioQueries } from '@pokedojo/db';
import { ScenarioPlayer } from '~/features/scenario-player/index.js';
import type { BoardState, DecisionScenario } from '@pokedojo/types';
import { scenarioData } from '~/content/scenarios/data.js';

function getSessionId(request: Request): string {
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/pokedojo-session=([^;]+)/);
  if (match) return match[1];
  return crypto.randomUUID();
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const scenarioSlug = params.scenarioSlug!;
  const sessionId = getSessionId(request);

  // Try Firestore first, fall back to hardcoded seed data
  const program = Effect.gen(function* () {
    const queries = yield* ScenarioQueries;
    const scenario = yield* queries.loadBySlug(scenarioSlug);
    const progress = yield* queries.loadProgress(sessionId, scenarioSlug);
    return { scenario, progress };
  }).pipe(
    Effect.provide(ScenarioQueriesLive),
  );

  const exit = await Effect.runPromiseExit(program);

  if (Exit.isSuccess(exit)) {
    const { scenario, progress } = exit.value;
    return {
      scenarioSlug,
      sessionId,
      scenario: scenario.definition as DecisionScenario,
      savedSnapshot: progress?.snapshot ?? null,
    };
  }

  // Fallback to hardcoded seed data
  const seedScenario = scenarioData[scenarioSlug];
  if (!seedScenario) {
    throw new Response('Scenario not found', { status: 404 });
  }

  return {
    scenarioSlug,
    sessionId,
    scenario: seedScenario,
    savedSnapshot: null,
  };
}

export async function action({ request, params }: ActionFunctionArgs) {
  const sessionId = getSessionId(request);
  const scenarioSlug = params.scenarioSlug!;
  const formData = await request.formData();
  const snapshot = JSON.parse(formData.get('snapshot') as string);

  const program = Effect.gen(function* () {
    const queries = yield* ScenarioQueries;
    yield* queries.saveProgress(sessionId, scenarioSlug, snapshot);
  }).pipe(Effect.provide(ScenarioQueriesLive));

  await Effect.runPromise(program);

  return { ok: true };
}

export default function ScenarioRoute() {
  const { scenarioSlug, sessionId, scenario, savedSnapshot } = useLoaderData<typeof loader>();

  const handleLoadScenario = async (_slug: string) => {
    const firstStep = scenario.steps[0];
    const defaultOpponent: BoardState = { active: '', bench: [], hand: [], discard: [], prizes: 6, deckCount: 60 };
    return {
      step: firstStep,
      boardState: firstStep.boardState,
      opponentBoard: firstStep.opponentBoard ?? defaultOpponent,
      opponentHandCount: firstStep.opponentHandCount ?? 3,
      steps: scenario.steps,
    };
  };

  const handleSaveProgress = async (snapshot: unknown) => {
    const formData = new FormData();
    formData.append('snapshot', JSON.stringify(snapshot));
    try {
      await fetch(`/gyms/card-chain/${scenarioSlug}`, {
        method: 'POST',
        body: formData,
      });
    } catch {
      // Silently fail — progress is best-effort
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
