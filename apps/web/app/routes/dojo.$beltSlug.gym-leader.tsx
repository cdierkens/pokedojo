import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { DojoQueries, DojoQueriesLive } from '@pokedojo/db';
import { computeGymLeaderProgressUpdate } from '@pokedojo/logic';
import { GymLeaderContentSchema } from '@pokedojo/types';
import { Effect, Option, Schema } from 'effect';
import { useEffect } from 'react';
import { useFetcher, useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';
import { GymLeaderPlayer } from '~/features/dojo/GymLeaderPlayer.js';
import { useSessionRecovery } from '~/features/workshop/useSessionRecovery';
import { useWorkspaceSession } from '~/features/workshop/useWorkspaceSession';
import { IdentityVerifierLive } from '~/lib/auth/identity.server';
import { getProgressUid, GymLeaderLockedError, GymLeaderMissingError, identifyProgressWriter, loadProgressFor } from '~/lib/dojo-progress.server';
import { requireFlag } from '~/lib/feature-flags.server';
import { buildMeta, SITE_URL } from '~/lib/meta';
import { useNotify } from '~/lib/notify';
import { requireFormData } from "~/lib/request-body";
import { runAction, runLoader } from '~/lib/run-effect';

export async function action({ params, request }: ActionFunctionArgs) {
  await requireFlag("dojo", request);
  const writer = await runAction(
    identifyProgressWriter(request).pipe(Effect.provide(IdentityVerifierLive)),
    { spanName: "action.dojo.gym-leader.identity" },
  );
  if (writer.uid === null) return writer.failure;
  const uid = writer.uid;
  const beltSlug = params.beltSlug!;
  const formData = await requireFormData(request);
  const passed = formData.get('passed') === 'true';

  const program = Effect.gen(function* () {
    const queries = yield* DojoQueries;
    const existing = yield* queries.loadProgress(uid, beltSlug);

    const progress = computeGymLeaderProgressUpdate({ existing, passed });
    yield* queries.saveProgress(uid, beltSlug, progress);

    return { beltEarned: progress.beltEarned, ok: true };
  });

  return runAction(
    program.pipe(Effect.provide(DojoQueriesLive)),
    { spanName: "action.dojo.gym-leader" },
  );
}

export function ErrorBoundary() {
  // A fresh device can hit the lock 403 before its auth cookie exists; re-run the loader once the session lands.
  useSessionRecovery();
  return <RouteErrorBoundary backTo={{ href: "/dojo", label: "Back to Dojo" }} />;
}

export default function GymLeaderRoute() {
  const { beltSlug, content, sessionUid } = useLoaderData<typeof loader>();
  useWorkspaceSession(sessionUid);
  const fetcher = useFetcher();
  const notify = useNotify();

  useEffect(() => {
    if (fetcher.state === 'idle' && fetcher.data) {
      const result = toResultRecord(fetcher.data);
      if (typeof result.error === 'object' && result.error !== null && 'message' in result.error) {
        notify(String(result.error.message), { type: 'error' });
      } else if (result.ok) {
        notify(typeof result.beltEarned === 'string'
          ? `Belt earned: ${result.beltEarned}`
          : 'Gym Leader challenge saved', { type: 'success' });
      }
    }
  }, [fetcher.state, fetcher.data, notify]);

  const isSaving = fetcher.state !== 'idle';

  const handleComplete = (passed: boolean) => {
    fetcher.submit(
      { passed: String(passed) },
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

  const program = Effect.gen(function* () {
    const uid = yield* getProgressUid(request);
    const queries = yield* DojoQueries;
    const belt = yield* queries.loadBelt(beltSlug);
    const progress = yield* loadProgressFor(uid, (id) => queries.loadProgress(id, beltSlug));

    // Require enough graduated katas
    const graduatedCount = progress?.graduatedKatas.length ?? 0;
    if (graduatedCount < belt.requiredGraduations) {
      return yield* Effect.fail(new GymLeaderLockedError({ beltSlug }));
    }

    if (!belt.gymLeaderSlug) {
      return yield* Effect.fail(new GymLeaderMissingError({ beltSlug }));
    }

    const kata = yield* queries.loadKata(belt.gymLeaderSlug);
    const content = yield* Schema.decodeUnknown(GymLeaderContentSchema, { onExcessProperty: 'ignore' })(kata.content);

    return { beltSlug, content, sessionUid: Option.getOrNull(uid) };
  });

  return runLoader(
    program.pipe(Effect.provide(DojoQueriesLive), Effect.provide(IdentityVerifierLive)),
    {
      errorMap: { BeltNotFoundError: 404, GymLeaderLockedError: 403, GymLeaderMissingError: 404, KataNotFoundError: 404 },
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

function toResultRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {};
}
