import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { DojoQueries, DojoQueriesLive } from '@pokedojo/db';
import { computeProgressUpdate } from '@pokedojo/logic';
import { QuizKataContentSchema, SequencingKataContentSchema, TrueFalseKataContentSchema } from '@pokedojo/types';
import { Effect, Option, Schema } from 'effect';
import { useEffect } from 'react';
import { useFetcher, useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';
import { QuizPlayer } from '~/features/dojo/QuizPlayer.js';
import { SequencingPlayer } from '~/features/dojo/SequencingPlayer.js';
import { TrueFalsePlayer } from '~/features/dojo/TrueFalsePlayer.js';
import { useSessionRecovery } from '~/features/workshop/useSessionRecovery';
import { useWorkspaceSession } from '~/features/workshop/useWorkspaceSession';
import { IdentityVerifierLive } from '~/lib/auth/identity.server';
import { getProgressUid, identifyProgressWriter, KataLockedError, loadProgressFor } from '~/lib/dojo-progress.server';
import { requireFlag } from '~/lib/feature-flags.server';
import { buildMeta, SITE_URL } from '~/lib/meta';
import { useNotify } from '~/lib/notify';
import { requireFormData } from "~/lib/request-body";
import { runAction, runLoader } from '~/lib/run-effect';

export async function action({ params, request }: ActionFunctionArgs) {
  await requireFlag("dojo", request);
  const writer = await runAction(
    identifyProgressWriter(request).pipe(Effect.provide(IdentityVerifierLive)),
    { spanName: "action.dojo.kata.identity" },
  );
  if (writer.uid === null) return writer.failure;
  const uid = writer.uid;
  const beltSlug = params.beltSlug!;
  const kataSlug = params.kataSlug!;
  const formData = await requireFormData(request);
  const graduated = formData.get('graduated') === 'true';

  const program = Effect.gen(function* () {
    const queries = yield* DojoQueries;
    const existing = yield* queries.loadProgress(uid, beltSlug);

    const kata = yield* queries.loadKata(kataSlug);
    const katas = yield* queries.loadKatasByBelt(beltSlug);

    const progress = computeProgressUpdate({ existing, graduated, kata });
    yield* queries.saveProgress(uid, beltSlug, progress);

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
  // A fresh device can hit the lock 403 before its auth cookie exists; re-run the loader once the session lands.
  useSessionRecovery();
  return <RouteErrorBoundary backTo={{ href: "/dojo", label: "Back to Dojo" }} />;
}

export default function KataPlayerRoute() {
  const { beltSlug, kata, nextKataSlug, sessionUid } = useLoaderData<typeof loader>();
  useWorkspaceSession(sessionUid);
  const fetcher = useFetcher();
  const notify = useNotify();

  useEffect(() => {
    if (fetcher.state === 'idle' && fetcher.data) {
      const result = toResultRecord(fetcher.data);
      if (typeof result.error === 'object' && result.error !== null && 'message' in result.error) {
        notify(String(result.error.message), { type: 'error' });
      } else if (result.ok) {
        notify('Kata progress saved', { type: 'success' });
      }
    }
  }, [fetcher.state, fetcher.data, notify]);

  const isSaving = fetcher.state !== 'idle';

  const handleGraduate = () => {
    fetcher.submit(
      { graduated: 'true' },
      { method: 'post' },
    );
  };

  return (
    <div className="max-w-4xl mx-auto py-8 px-4">
      {isSaving && (
        <div className="mb-4 text-center text-sm text-content-subtle animate-pulse">
          Saving progress…
        </div>
      )}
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

  const program = Effect.gen(function* () {
    const uid = yield* getProgressUid(request);
    const queries = yield* DojoQueries;
    const kata = yield* queries.loadKata(kataSlug);
    const katas = yield* queries.loadKatasByBelt(beltSlug);
    const progress = yield* loadProgressFor(uid, (id) => queries.loadProgress(id, beltSlug));

    // First kata is always unlocked (progress default matches KataList's ?? 1).
    const highestUnlocked = progress?.highestUnlocked ?? 1;
    if (kata.order > highestUnlocked) {
      return yield* Effect.fail(new KataLockedError({ kataSlug }));
    }

    const nextKata = katas.find((k) => k.order === kata.order + 1);

    return {
      beltSlug,
      kata,
      nextKataSlug: nextKata?.slug ?? null,
      sessionUid: Option.getOrNull(uid),
    };
  });

  return runLoader(
    program.pipe(Effect.provide(DojoQueriesLive), Effect.provide(IdentityVerifierLive)),
    {
      errorMap: { KataLockedError: 403, KataNotFoundError: 404 },
      spanName: "loader.dojo.kata",
    },
  );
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
      return <p className="text-content-subtle">Unsupported kata format: {kata.format}</p>;
  }
}

function toResultRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {};
}
