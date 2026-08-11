import type { BoardState } from '@pokedojo/types';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { ScenarioQueries, ScenarioQueriesLive } from '@pokedojo/db';
import { DecisionScenarioSchema, ProReplayScenarioSchema } from '@pokedojo/types';
import { Effect, Schema } from 'effect';
import { useEffect } from 'react';
import { useFetcher, useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';
import { ScenarioPlayer } from '~/features/scenario-player/index.js';
import { ProReplayPlayer } from '~/features/scenario-player/ProReplayPlayer.js';
import { requireFlag } from '~/lib/feature-flags.server';
import { buildMeta, SITE_URL } from '~/lib/meta';
import { useNotify } from '~/lib/notify';
import { runAction, runLoader } from '~/lib/run-effect';

export async function action({ params, request }: ActionFunctionArgs) {
  const sessionId = getSessionId(request);
  const scenarioSlug = params.scenarioSlug!;
  const formData = await request.formData();
  const snapshotRaw = formData.get('snapshot');
  const snapshot = JSON.parse(typeof snapshotRaw === 'string' ? snapshotRaw : '');

  const program = Effect.gen(function* () {
    const queries = yield* ScenarioQueries;
    yield* queries.saveProgress(sessionId, scenarioSlug, snapshot);
    return { ok: true };
  });

  return runAction(
    program.pipe(Effect.provide(ScenarioQueriesLive)),
    { errorMap: { FirestoreConnectionError: 503 }, spanName: "action.gyms.scenario" },
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/gyms", label: "Back to Gyms" }} />;
}

export async function loader({ params, request }: LoaderFunctionArgs) {
  await requireFlag("dojo", request);
  const scenarioSlug = params.scenarioSlug!;
  const gymSlug = params.gymSlug!;
  const sessionId = getSessionId(request);

  const loadScenarioEffect = Effect.gen(function* () {
    const queries = yield* ScenarioQueries;

    if (gymSlug === "play-like-a-pro") {
      const raw = yield* queries.loadRawBySlug(scenarioSlug);
      const decoded = yield* Schema.decodeUnknown(ProReplayScenarioSchema, { onExcessProperty: "ignore" })(raw);
      return { gymSlug, proReplayScenario: decoded, scenario: null };
    }

    const scenario = yield* queries.loadBySlug(scenarioSlug);
    const decoded = yield* Schema.decodeUnknown(DecisionScenarioSchema, { onExcessProperty: "ignore" })(scenario);
    return { gymSlug, proReplayScenario: null, scenario: decoded };
  });

  const loadProgressEffect = Effect.gen(function* () {
    const queries = yield* ScenarioQueries;
    return yield* queries.loadProgress(sessionId, scenarioSlug);
  });

  const { gymSlug: gym, proReplayScenario, scenario } = await runLoader(
    loadScenarioEffect.pipe(Effect.provide(ScenarioQueriesLive)),
    {
      errorMap: {
        FirestoreConnectionError: 503,
        ScenarioNotFoundError: 404,
      },
      spanName: "loader.gyms.scenario",
    },
  );

  // Progress is non-critical UX metadata: a fresh session or a transient
  // Firestore blip should not take down a fully-playable scenario page. We
  // deliberately swallow errors here (typed-caught, logged) and degrade to
  // savedSnapshot=null. This is a documented exception to the silent-recovery
  // ban — the scenario is idempotent to progress being absent.
  const progress = await runLoader(
    loadProgressEffect.pipe(
      Effect.tapError((err) =>
        Effect.sync(() => {
          // eslint-disable-next-line no-console
          console.warn(
            `[gyms.$gymSlug.$scenarioSlug] loadProgress degraded to null: ${JSON.stringify(err)}`,
          );
        }),
      ),
      // eslint-disable-next-line no-restricted-syntax
      Effect.catchAll(() => Effect.succeed(null)),
      Effect.provide(ScenarioQueriesLive),
    ),
    { spanName: "loader.gyms.progress" },
  );

  return {
    gymSlug: gym,
    proReplayScenario,
    savedSnapshot: progress?.snapshot ?? null,
    scenario,
    scenarioSlug,
    sessionId,
  };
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
  const fetcher = useFetcher();
  const notify = useNotify();

  useEffect(() => {
    if (fetcher.state === 'idle' && fetcher.data) {
      const result = toResultRecord(fetcher.data);
      if (!result.ok) {
        notify('Failed to save progress', { type: 'error' });
      }
    }
  }, [fetcher.state, fetcher.data, notify]);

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
    fetcher.submit(formData, { method: 'post' });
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

function toResultRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {};
}
