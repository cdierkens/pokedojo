import { useLoaderData } from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { Effect, Exit, Cause } from 'effect';
import { ScenarioQueriesLive, ScenarioQueries, ScenarioNotFoundError, FirestoreConnectionError, FirestorePermissionError, FirestoreUnknownError } from '@pokedojo/db';
import { ScenarioPlayer } from '~/features/scenario-player/index.js';
import type { BoardState, DecisionScenario } from '@pokedojo/types';

function getSessionId(request: Request): string {
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/pokedojo-session=([^;]+)/);
  if (match) return match[1];
  return crypto.randomUUID();
}

function handleFirestoreError(error: unknown, scenarioSlug: string): never {
  if (error instanceof ScenarioNotFoundError) {
    console.error(`[loader] Scenario not found: "${scenarioSlug}" (${error})`);
    throw new Response(`Scenario "${scenarioSlug}" not found`, { status: 404 });
  }
  if (error instanceof FirestoreConnectionError) {
    console.error(`[loader] Firestore connection error for "${scenarioSlug}": ${error}`);
    throw new Response('Database unavailable', { status: 503 });
  }
  if (error instanceof FirestorePermissionError) {
    console.error(`[loader] Firestore permission error for "${scenarioSlug}": ${error}`);
    throw new Response('Database access denied', { status: 500 });
  }
  if (error instanceof FirestoreUnknownError) {
    console.error(`[loader] Unknown Firestore error for "${scenarioSlug}": ${error}`);
    throw new Response('Internal server error', { status: 500 });
  }
  console.error(`[loader] Unexpected error for "${scenarioSlug}":`, error);
  throw new Response('Internal server error', { status: 500 });
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const scenarioSlug = params.scenarioSlug!;
  const sessionId = getSessionId(request);

  const program = Effect.gen(function* () {
    const queries = yield* ScenarioQueries;
    const scenario = yield* queries.loadBySlug(scenarioSlug);
    const progress = yield* queries.loadProgress(sessionId, scenarioSlug);
    return { scenario, progress };
  });

  const exit = await Effect.runPromiseExit(program.pipe(
    Effect.provide(ScenarioQueriesLive),
  ));

  if (Exit.isSuccess(exit)) {
    const { scenario, progress } = exit.value;
    return {
      scenarioSlug,
      sessionId,
      scenario: scenario.definition as DecisionScenario,
      savedSnapshot: progress?.snapshot ?? null,
    };
  }

  const cause = exit.cause;
  const errors = Cause.failures(cause);
  const firstError = errors[0];
  if (firstError) {
    handleFirestoreError(firstError, scenarioSlug);
  }

  const defect = Cause.defects(cause);
  if (defect.length > 0) {
    handleFirestoreError(defect[0], scenarioSlug);
  }

  throw new Response(`Failed to load scenario: ${Cause.pretty(cause)}`, { status: 500 });
}

export async function action({ request, params }: ActionFunctionArgs) {
  const sessionId = getSessionId(request);
  const scenarioSlug = params.scenarioSlug!;
  const formData = await request.formData();
  const snapshot = JSON.parse(formData.get('snapshot') as string);

  const program = Effect.gen(function* () {
    const queries = yield* ScenarioQueries;
    yield* queries.saveProgress(sessionId, scenarioSlug, snapshot);
  });

  const exit = await Effect.runPromiseExit(program.pipe(
    Effect.provide(ScenarioQueriesLive),
  ));

  if (Exit.isSuccess(exit)) {
    return { ok: true };
  }

  const cause = exit.cause;
  const errors = Cause.failures(cause);
  const firstError = errors[0];
  if (firstError) {
    console.error(`[action] Failed to save progress for scenario "${scenarioSlug}": ${firstError}`);
    if (firstError instanceof FirestoreConnectionError) {
      throw new Response('Database unavailable', { status: 503 });
    }
    if (firstError instanceof FirestorePermissionError) {
      throw new Response('Database access denied', { status: 500 });
    }
  }

  console.error(`[action] Full cause:`, Cause.pretty(cause));
  throw new Response('Failed to save progress', { status: 500 });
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
