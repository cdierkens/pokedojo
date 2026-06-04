import type { BoardState } from '@pokedojo/types';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { FirestoreConnectionError, FirestorePermissionError, FirestoreUnknownError, ScenarioNotFoundError, ScenarioQueries, ScenarioQueriesLive } from '@pokedojo/db';
import { DecisionScenarioSchema, ProReplayScenarioSchema } from '@pokedojo/types';
import { Cause, Chunk, Effect, Exit, Schema } from 'effect';
import { useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';
import { ScenarioPlayer } from '~/features/scenario-player/index.js';
import { ProReplayPlayer } from '~/features/scenario-player/ProReplayPlayer.js';
import { requireFlag } from '~/lib/feature-flags.server';
import { buildMeta, SITE_URL } from '~/lib/meta';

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
  if (firstError instanceof FirestoreConnectionError) {
    return rejectWithLoggedResponse(
      `[action] Failed to save progress for scenario "${scenarioSlug}": ${firstError}`,
      new Response('Database unavailable', { status: 503 }),
    );
  }
  if (firstError instanceof FirestorePermissionError) {
    return rejectWithLoggedResponse(
      `[action] Failed to save progress for scenario "${scenarioSlug}": ${firstError}`,
      new Response('Database access denied', { status: 500 }),
    );
  }

  return rejectWithLoggedResponse(
    `[action] Failed to save progress for scenario "${scenarioSlug}": ${Cause.pretty(cause)}`,
    new Response('Failed to save progress', { status: 500 }),
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/gyms", label: "Back to Gyms" }} />;
}

export async function loader({ params, request }: LoaderFunctionArgs) {
  await requireFlag("gyms", request);
  const scenarioSlug = params.scenarioSlug!;
  const gymSlug = params.gymSlug!;
  const sessionId = getSessionId(request);

  const program = Effect.gen(function* () {
    const queries = yield* ScenarioQueries;
    const progress = yield* queries.loadProgress(sessionId, scenarioSlug);

    if (gymSlug === "play-like-a-pro") {
      const raw = yield* queries.loadRawBySlug(scenarioSlug);
      const decoded = yield* Schema.decodeUnknown(ProReplayScenarioSchema, { onExcessProperty: "ignore" })(raw);
      return { gymSlug, progress, proReplayScenario: decoded, scenario: null };
    }

    const scenario = yield* queries.loadBySlug(scenarioSlug);
    const decoded = yield* Schema.decodeUnknown(DecisionScenarioSchema, { onExcessProperty: "ignore" })(scenario);
    return { gymSlug, progress, proReplayScenario: null, scenario: decoded };
  });

  const exit = await Effect.runPromiseExit(program.pipe(
    Effect.provide(ScenarioQueriesLive),
  ));

  if (Exit.isSuccess(exit)) {
    const { gymSlug: gym, progress, proReplayScenario, scenario } = exit.value;
    return {
      gymSlug: gym,
      proReplayScenario,
      savedSnapshot: progress?.snapshot ?? null,
      scenario,
      scenarioSlug,
      sessionId,
    };
  }

  const cause = exit.cause;
  const errors = Chunk.toReadonlyArray(Cause.failures(cause));
  const firstError = errors[0];
  if (firstError) {
    return handleFirestoreError(firstError, scenarioSlug);
  }

  const defects = Chunk.toReadonlyArray(Cause.defects(cause));
  if (defects.length > 0) {
    return handleFirestoreError(defects[0], scenarioSlug);
  }

  return rejectWithLoggedResponse(
    `[loader] Failed to load scenario "${scenarioSlug}": ${Cause.pretty(cause)}`,
    new Response(`Failed to load scenario: ${Cause.pretty(cause)}`, { status: 500 }),
  );
}

export function meta({ params }: { params: { gymSlug?: string; scenarioSlug?: string } }) {
  const scenario = params.scenarioSlug ?? "scenario";
  const title = scenario.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return buildMeta({
    description: `Interactive training scenario: ${title}. Practice real Pokémon TCG game decisions.`,
    title,
    url: `${SITE_URL}/gyms/${params.gymSlug ?? ""}/${scenario}`,
  });
}

export default function ScenarioRoute() {
  const { gymSlug, proReplayScenario, savedSnapshot, scenario, scenarioSlug, sessionId } = useLoaderData<typeof loader>();

  // Pro Replay mode
  if (gymSlug === "play-like-a-pro") {
    return (
      <div className="max-w-6xl mx-auto py-6 px-4">
        <ProReplayPlayer scenario={proReplayScenario} />
      </div>
    );
  }

  // Legacy decision trainer mode
  if (!scenario) return null;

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
    return fetch(`/gyms/${gymSlug}/${scenarioSlug}`, {
      body: formData,
      method: 'POST',
    }).then(() => undefined, () => undefined);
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

function handleFirestoreError(error: unknown, scenarioSlug: string): Promise<never> {
  if (error instanceof ScenarioNotFoundError) {
    return rejectWithLoggedResponse(
      `[loader] Scenario not found: "${scenarioSlug}" (${error})`,
      new Response(`Scenario "${scenarioSlug}" not found`, { status: 404 }),
    );
  }
  if (error instanceof FirestoreConnectionError) {
    return rejectWithLoggedResponse(
      `[loader] Firestore connection error for "${scenarioSlug}": ${error}`,
      new Response('Database unavailable', { status: 503 }),
    );
  }
  if (error instanceof FirestorePermissionError) {
    return rejectWithLoggedResponse(
      `[loader] Firestore permission error for "${scenarioSlug}": ${error}`,
      new Response('Database access denied', { status: 500 }),
    );
  }
  if (error instanceof FirestoreUnknownError) {
    return rejectWithLoggedResponse(
      `[loader] Unknown Firestore error for "${scenarioSlug}": ${error}`,
      new Response('Internal server error', { status: 500 }),
    );
  }

  return rejectWithLoggedResponse(
    `[loader] Unexpected error for "${scenarioSlug}": ${String(error)}`,
    new Response('Internal server error', { status: 500 }),
  );
}

async function rejectWithLoggedResponse(message: string, response: Response): Promise<never> {
  await Effect.runPromise(Effect.logError(message));
  return Promise.reject(response);
}
