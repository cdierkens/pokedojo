import type { LoaderFunctionArgs } from 'react-router';

import { DojoQueries, DojoQueriesLive } from '@pokedojo/db';
import { Effect } from 'effect';
import { useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';
import { KataList } from '~/features/dojo/KataList.js';
import { requireFlag } from '~/lib/feature-flags.server';
import { buildMeta, SITE_URL } from '~/lib/meta';
import { runLoader } from '~/lib/run-effect';

export default function BeltDetailRoute() {
  const { belt, katas, progress } = useLoaderData<typeof loader>();
  return (
    <div className="max-w-4xl mx-auto py-12 px-4">
      <KataList belt={belt} katas={katas} progress={progress} />
    </div>
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/dojo", label: "Back to Dojo" }} />;
}

export async function loader({ params, request }: LoaderFunctionArgs) {
  await requireFlag("dojo", request);
  const beltSlug = params.beltSlug!;
  const sessionId = getSessionId(request);

  const program = Effect.gen(function* () {
    const queries = yield* DojoQueries;
    const belt = yield* queries.loadBelt(beltSlug);
    const katas = yield* queries.loadKatasByBelt(beltSlug);
    const progress = yield* queries.loadProgress(sessionId, beltSlug).pipe(
      Effect.catchAll(() => Effect.succeed(null)),
    );
    return { belt, katas, progress };
  });

  return runLoader(
    program.pipe(Effect.provide(DojoQueriesLive)),
    {
      errorMap: { BeltNotFoundError: 404 },
      spanName: "loader.dojo.belt",
    },
  );
}

export function meta({ params }: { params: { beltSlug?: string } }) {
  const belt = params.beltSlug ?? "belt";
  const title = belt.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) + " Belt";
  return buildMeta({
    description: `${title} training katas in The Dojo. Practice and master Pokémon TCG fundamentals.`,
    title: `${title} — The Dojo`,
    url: `${SITE_URL}/dojo/${belt}`,
  });
}

function getSessionId(request: Request): string {
  const cookie = request.headers.get('cookie') || '';
  const match = /pokedojo-session=([^;]+)/.exec(cookie);
  if (match) return match[1];
  return crypto.randomUUID();
}
