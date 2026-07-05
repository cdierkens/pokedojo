import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { DojoQueries, DojoQueriesLive } from '@pokedojo/db';
import { computeProgressUpdate } from '@pokedojo/logic';
import { QuizKataContentSchema, SequencingKataContentSchema, TrueFalseKataContentSchema } from '@pokedojo/types';
import { Effect, Schema } from 'effect';
import { data, useFetcher, useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';
import { QuizPlayer } from '~/features/dojo/QuizPlayer.js';
import { SequencingPlayer } from '~/features/dojo/SequencingPlayer.js';
import { TrueFalsePlayer } from '~/features/dojo/TrueFalsePlayer.js';
import { getOrCreateDojoSession } from '~/lib/dojo-session.server';
import { requireFlag } from '~/lib/feature-flags.server';
import { buildMeta, SITE_URL } from '~/lib/meta';
import { runAction, runLoader } from '~/lib/run-effect';

export async function action({ params, request }: ActionFunctionArgs) {
  const { sessionId } = getOrCreateDojoSession(request);
  const beltSlug = params.beltSlug!;
  const kataSlug = params.kataSlug!;
  const formData = await request.formData();
  const graduated = formData.get('graduated') === 'true';

  const program = Effect.gen(function* () {
    const queries = yield* DojoQueries;
    const existing = yield* queries.loadProgress(sessionId, beltSlug).pipe(
      Effect.catchAll(() => Effect.succeed(null)),
    );

    const kata = yield* queries.loadKata(kataSlug);
    const katas = yield* queries.loadKatasByBelt(beltSlug);

    const progress = computeProgressUpdate({ existing, graduated, kata });
    yield* queries.saveProgress(sessionId, beltSlug, progress);

    const nextKata = katas.find((k) => k.order === kata.order + 1);
    return { nextKataSlug: nextKata?.slug ?? null, ok: true };
  });

  return runAction(
    program.pipe(Effect.provide(DojoQueriesLive)),
    {
      errorMap: { KataNotFoundError: 404 },
      spanName: "action.dojo.kata",
    },
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/dojo", label: "Back to Dojo" }} />;
}

export default function KataPlayerRoute() {
  const { beltSlug, kata, nextKataSlug } = useLoaderData<typeof loader>();
  const fetcher = useFetcher();

  const handleGraduate = () => {
    fetcher.submit(
      { graduated: 'true' },
      { method: 'post' },
    );
  };

  return (
    <div className="max-w-4xl mx-auto py-8 px-4">
      <h1 className="text-2xl font-bold text-content-primary mb-6">{kata.title}</h1>
      <KataPlayer
        beltSlug={beltSlug}
        kata={kata}
        key={kata.slug}
        nextKataSlug={nextKataSlug}
        onGraduate={handleGraduate}
      />
    </div>
  );
}

export async function loader({ params, request }: LoaderFunctionArgs) {
  await requireFlag("dojo", request);
  const beltSlug = params.beltSlug!;
  const kataSlug = params.kataSlug!;
  const { cookieHeader, sessionId } = getOrCreateDojoSession(request);

  const program = Effect.gen(function* () {
    const queries = yield* DojoQueries;
    const kata = yield* queries.loadKata(kataSlug);
    const katas = yield* queries.loadKatasByBelt(beltSlug);
    const progress = yield* queries.loadProgress(sessionId, beltSlug).pipe(
      Effect.catchAll(() => Effect.succeed(null)),
    );

    // First kata is always unlocked (progress default matches KataList's ?? 1).
    const highestUnlocked = progress?.highestUnlocked ?? 1;
    if (kata.order > highestUnlocked) {
      // eslint-disable-next-line no-restricted-syntax -- React Router requires throwing Response for locked katas
      throw new Response("Kata is locked", { status: 403 });
    }

    const nextKata = katas.find((k) => k.order === kata.order + 1);

    return {
      beltSlug,
      kata,
      nextKataSlug: nextKata?.slug ?? null,
    };
  });

  const result = await runLoader(
    program.pipe(Effect.provide(DojoQueriesLive)),
    {
      errorMap: { KataNotFoundError: 404 },
      spanName: "loader.dojo.kata",
    },
  );

  return data(result, { headers: { 'Set-Cookie': cookieHeader } });
}

export function meta({ params }: { params: { beltSlug?: string; kataSlug?: string } }) {
  const kata = params.kataSlug ?? "kata";
  const title = kata.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return buildMeta({
    description: `Practice: ${title}. Interactive Pokémon TCG training kata.`,
    title: `${title} — The Dojo`,
    url: `${SITE_URL}/dojo/${params.beltSlug ?? ""}/${kata}`,
  });
}

function KataPlayer({
  beltSlug,
  kata,
  nextKataSlug,
  onGraduate,
}: {
  beltSlug: string;
  kata: { content: unknown; format: string; passingScore: number; questionsPerAttempt: number };
  nextKataSlug: null | string;
  onGraduate: () => void;
}) {
  switch (kata.format) {
    case 'quiz':
      return (
        <QuizPlayer
          beltSlug={beltSlug}
          content={Schema.decodeUnknownSync(QuizKataContentSchema, { onExcessProperty: 'ignore' })(kata.content)}
          nextKataSlug={nextKataSlug}
          onGraduate={onGraduate}
          passingScore={kata.passingScore}
          questionsPerAttempt={kata.questionsPerAttempt}
        />
      );
    case 'sequencing':
      return (
        <SequencingPlayer
          beltSlug={beltSlug}
          content={Schema.decodeUnknownSync(SequencingKataContentSchema, { onExcessProperty: 'ignore' })(kata.content)}
          nextKataSlug={nextKataSlug}
          onGraduate={onGraduate}
          passingScore={kata.passingScore}
          questionsPerAttempt={kata.questionsPerAttempt}
        />
      );
    case 'true-false':
      return (
        <TrueFalsePlayer
          beltSlug={beltSlug}
          content={Schema.decodeUnknownSync(TrueFalseKataContentSchema, { onExcessProperty: 'ignore' })(kata.content)}
          nextKataSlug={nextKataSlug}
          onGraduate={onGraduate}
          passingScore={kata.passingScore}
          questionsPerAttempt={kata.questionsPerAttempt}
        />
      );
    default:
      return <p className="text-content-muted">Unsupported kata format: {kata.format}</p>;
  }
}
