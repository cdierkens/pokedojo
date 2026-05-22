import type { BoardState } from '@pokedojo/types';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { FirestoreConnectionError, FirestorePermissionError, FirestoreUnknownError, ScenarioNotFoundError, ScenarioQueries, ScenarioQueriesLive } from '@pokedojo/db';
import { DecisionScenarioSchema } from '@pokedojo/types';
import { Cause, Chunk, Effect, Exit, Schema } from 'effect';
import { useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';
import { ScenarioPlayer } from '~/features/scenario-player/index.js';

export async function action({ params, request }: ActionFunctionArgs) {
  const sessionId = getSessionId(request);
  const scenarioSlug = params.scenarioSlug!;
  const formData = await request.formData();
  const snapshotRaw = formData.get('snapshot');
  const snapshot = JSON.parse(typeof snapshotRaw === 'string' ? snapshotRaw : '');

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
  const errors = Chunk.toReadonlyArray(Cause.failures(cause));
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

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/gyms", label: "Back to Gyms" }} />;
}

export async function loader({ params, request }: LoaderFunctionArgs) {
  const scenarioSlug = params.scenarioSlug!;
  const sessionId = getSessionId(request);

  const program = Effect.gen(function* () {
    const queries = yield* ScenarioQueries;
    const scenario = yield* queries.loadBySlug(scenarioSlug);
    const progress = yield* queries.loadProgress(sessionId, scenarioSlug);
    return { progress, scenario };
  });

  const exit = await Effect.runPromiseExit(program.pipe(
    Effect.provide(ScenarioQueriesLive),
  ));

  if (Exit.isSuccess(exit)) {
    const { progress, scenario } = exit.value;
    const decoded = Schema.decodeUnknownSync(DecisionScenarioSchema, { onExcessProperty: "ignore" })(scenario);
    return {
      savedSnapshot: progress?.snapshot ?? null,
      scenario: decoded,
      scenarioSlug,
      sessionId,
    };
  }

  const cause = exit.cause;
  const errors = Chunk.toReadonlyArray(Cause.failures(cause));
  const firstError = errors[0];
  if (firstError) {
    handleFirestoreError(firstError, scenarioSlug);
  }

  const defects = Chunk.toReadonlyArray(Cause.defects(cause));
  if (defects.length > 0) {
    handleFirestoreError(defects[0], scenarioSlug);
  }

  throw new Response(`Failed to load scenario: ${Cause.pretty(cause)}`, { status: 500 });
}

export default function ScenarioRoute() {
  const { savedSnapshot, scenario, scenarioSlug, sessionId } = useLoaderData<typeof loader>();

  const handleLoadScenario = async (_slug: string) => {
    const firstStep = scenario.steps[0];
    const defaultOpponent: BoardState = { active: '', bench: [], deckCount: 60, discard: [], hand: [], prizes: 6 };
    return {
      boardState: firstStep.boardState,
      opponentBoard: firstStep.opponentBoard ?? defaultOpponent,
      opponentHandCount: firstStep.opponentHandCount ?? 3,
      step: firstStep,
      steps: scenario.steps,
    };
  };

  const handleSaveProgress = async (snapshot: unknown) => {
    const formData = new FormData();
    formData.append('snapshot', JSON.stringify(snapshot));
    try {
      await fetch(`/gyms/card-chain/${scenarioSlug}`, {
        body: formData,
        method: 'POST',
      });
    } catch {
      // Silently fail — progress is best-effort
    }
  };

  return (
    <div className="max-w-6xl mx-auto py-6 px-4">
      <ScenarioPlayer
        onLoadScenario={handleLoadScenario}
        onSaveProgress={handleSaveProgress}
        savedSnapshot={savedSnapshot}
        scenarioSlug={scenarioSlug}
        sessionId={sessionId}
      />
    </div>
  );
}

function getSessionId(request: Request): string {
  const cookie = request.headers.get('cookie') || '';
  const match = /pokedojo-session=([^;]+)/.exec(cookie);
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
