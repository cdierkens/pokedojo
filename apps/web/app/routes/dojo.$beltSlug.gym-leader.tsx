import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { DojoQueries, DojoQueriesLive } from '@pokedojo/db';
import { computeGymLeaderProgressUpdate } from '@pokedojo/logic';
import { GymLeaderContentSchema } from '@pokedojo/types';
import { Effect, Schema } from 'effect';
import { useFetcher, useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';
import { GymLeaderPlayer } from '~/features/dojo/GymLeaderPlayer.js';
import { requireFlag } from '~/lib/feature-flags.server';
import { buildMeta, SITE_URL } from '~/lib/meta';
import { runAction, runLoader } from '~/lib/run-effect';

export async function action({ params, request }: ActionFunctionArgs) {
  const sessionId = getSessionId(request);
  const beltSlug = params.beltSlug!;
  const formData = await request.formData();
  const passed = formData.get('passed') === 'true';

  const program = Effect.gen(function* () {
    const queries = yield* DojoQueries;
    const existing = yield* queries.loadProgress(sessionId, beltSlug).pipe(
      Effect.catchAll(() => Effect.succeed(null)),
    );

    const progress = computeGymLeaderProgressUpdate({ existing, passed });
    yield* queries.saveProgress(sessionId, beltSlug, progress);

    return { beltEarned: progress.beltEarned, ok: true };
  });

  return runAction(
    program.pipe(Effect.provide(DojoQueriesLive)),
    { spanName: "action.dojo.gym-leader" },
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/dojo", label: "Back to Dojo" }} />;
}

export default function GymLeaderRoute() {
  const { beltSlug, content } = useLoaderData<typeof loader>();
  const fetcher = useFetcher();

  const handleComplete = (passed: boolean) => {
    fetcher.submit(
      { passed: String(passed) },
      { method: 'post' },
    );
  };

  return (
    <div className="max-w-4xl mx-auto py-8 px-4">
      <GymLeaderPlayer
        beltSlug={beltSlug}
        content={content}
        onComplete={handleComplete}
      />
    </div>
  );
}

export async function loader({ params, request }: LoaderFunctionArgs) {
  await requireFlag("dojo", request);
  const beltSlug = params.beltSlug!;
  const sessionId = getSessionId(request);

  const program = Effect.gen(function* () {
    const queries = yield* DojoQueries;
    const belt = yield* queries.loadBelt(beltSlug);
    const progress = yield* queries.loadProgress(sessionId, beltSlug).pipe(
      Effect.catchAll(() => Effect.succeed(null)),
    );

    // Require enough graduated katas
    const graduatedCount = progress?.graduatedKatas.length ?? 0;
    if (graduatedCount < belt.requiredGraduations) {
      // eslint-disable-next-line no-restricted-syntax -- React Router requires thrown Response for locked content
      throw new Response("Gym Leader locked", { status: 403 });
    }

    if (!belt.gymLeaderSlug) {
      // eslint-disable-next-line no-restricted-syntax -- React Router requires thrown Response for missing gym leader
      throw new Response("No Gym Leader configured", { status: 404 });
    }

    const kata = yield* queries.loadKata(belt.gymLeaderSlug);
    const content = Schema.decodeUnknownSync(GymLeaderContentSchema, { onExcessProperty: 'ignore' })(kata.content);

    return { beltSlug, content };
  });

  return runLoader(
    program.pipe(Effect.provide(DojoQueriesLive)),
    {
      errorMap: { BeltNotFoundError: 404, KataNotFoundError: 404 },
      spanName: "loader.dojo.gym-leader",
    },
  );
}

export function meta({ params }: { params: { beltSlug?: string } }) {
  const belt = params.beltSlug ?? "belt";
  const title = belt.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return buildMeta({
    description: `Gym Leader challenge for ${title} Belt. Prove your mastery across all techniques.`,
    title: `Gym Leader — ${title} Belt`,
    url: `${SITE_URL}/dojo/${belt}/gym-leader`,
  });
}

function getSessionId(request: Request): string {
  const cookie = request.headers.get('cookie') || '';
  const match = /pokedojo-session=([^;]+)/.exec(cookie);
  if (match) return match[1];
  return crypto.randomUUID();
}
