import type { LoaderFunctionArgs } from 'react-router';

import { DojoQueries, DojoQueriesLive } from '@pokedojo/db';
import { Effect } from 'effect';
import { useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';
import { BeltOverview } from '~/features/dojo/BeltOverview.js';
import { requireFlag } from '~/lib/feature-flags.server';
import { buildMeta, SITE_URL } from '~/lib/meta';
import { runLoader } from '~/lib/run-effect';

export default function DojoIndex() {
  const { beltData } = useLoaderData<typeof loader>();
  const belts = beltData.map((bd) => bd.belt);
  const progress: Record<string, import('@pokedojo/types').UserBeltProgress> = {};
  for (const bd of beltData) {
    if (bd.progress) {
      progress[bd.belt.slug] = bd.progress;
    }
  }
  return (
    <div className="max-w-4xl mx-auto py-12 px-4">
      <BeltOverview belts={belts} progress={progress} />
    </div>
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("dojo", request);
  const sessionId = getSessionId(request);

  const program = Effect.gen(function* () {
    const queries = yield* DojoQueries;
    const belts = yield* queries.loadBelts();

    const progressList = yield* Effect.all(
      belts.map((belt) =>
        queries.loadProgress(sessionId, belt.slug).pipe(
          Effect.catchAll(() => Effect.succeed(null)),
        ),
      ),
    );

    return belts.map((belt, i) => ({
      belt,
      progress: progressList[i] ?? null,
    }));
  });

  const beltData = await runLoader(
    program.pipe(Effect.provide(DojoQueriesLive)),
    { spanName: "loader.dojo.index" },
  );

  return { beltData };
}

export function meta() {
  return buildMeta({
    description: "Master Pokémon TCG fundamentals through interactive training katas. Start your journey with White Belt.",
    title: "The Dojo",
    url: `${SITE_URL}/dojo`,
  });
}

function getSessionId(request: Request): string {
  const cookie = request.headers.get('cookie') || '';
  const match = /pokedojo-session=([^;]+)/.exec(cookie);
  if (match) return match[1];
  return crypto.randomUUID();
}
