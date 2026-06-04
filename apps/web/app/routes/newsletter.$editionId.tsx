import {
  EditionNotFoundError,
  FirestoreConnectionError,
  FirestorePermissionError,
  NewsletterQueries,
  NewsletterQueriesLive,
} from '@pokedojo/db';
import { Cause, Chunk, Effect, Exit } from 'effect';
import { type LoaderFunctionArgs } from 'react-router';
import { Link, useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';
import { buildMeta, SITE_URL } from '~/lib/meta';

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/newsletter", label: "Back to newsletter" }} />;
}

export async function loader({ params }: LoaderFunctionArgs) {
  const editionId = params.editionId;
  if (!editionId) {
    return Promise.reject(new Response('Edition ID required', { status: 400 }));
  }

  const program = Effect.gen(function* () {
    const queries = yield* NewsletterQueries;
    return yield* queries.getEdition(editionId);
  });

  const exit = await Effect.runPromiseExit(program.pipe(
    Effect.provide(NewsletterQueriesLive),
  ));

  if (Exit.isSuccess(exit)) {
    return { edition: exit.value };
  }

  const errors = Chunk.toReadonlyArray(Cause.failures(exit.cause));
  const firstError = errors[0];
  if (firstError instanceof EditionNotFoundError) {
    return Promise.reject(new Response('Edition not found', { status: 404 }));
  }
  if (firstError instanceof FirestoreConnectionError) {
    return Promise.reject(new Response('Database unavailable', { status: 503 }));
  }
  if (firstError instanceof FirestorePermissionError) {
    return Promise.reject(new Response('Database access denied', { status: 500 }));
  }
  return Promise.reject(new Response('Unexpected error loading edition', { status: 500 }));
}

export function meta({ data }: { data: undefined | { edition: { id: string } } }) {
  if (!data) return [{ title: "Newsletter | PokeDojo" }];
  return buildMeta({
    description: `PokeDojo weekly newsletter edition — competitive Pokémon TCG meta updates and strategy tips.`,
    title: `Newsletter — ${formatDate(data.edition.id)}`,
    url: `${SITE_URL}/newsletter/${data.edition.id}`,
  });
}

export default function NewsletterDetail() {
  const { edition } = useLoaderData<typeof loader>();

  return (
    <div className="max-w-4xl mx-auto py-12 px-4">
      {/* Header */}
      <div className="mb-8">
        <Link
          className="text-sm text-content-muted hover:text-brand transition-colors mb-4 inline-block"
          to="/newsletter"
        >
          ← All editions
        </Link>
        <div className="flex items-center gap-3">
          <h1 className="text-3xl font-bold text-content-primary">
            {formatDate(edition.id)}
          </h1>
          {edition.status === 'draft' && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-yellow-500/20 text-yellow-400 uppercase">
              Draft
            </span>
          )}
          {edition.status === 'sent' && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-green-500/20 text-green-400 uppercase">
              Sent
            </span>
          )}
          {edition.status === 'sending' && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 uppercase">
              Sending
            </span>
          )}
        </div>
      </div>

      {/* Intro */}
      <p className="text-content-secondary text-lg mb-10 leading-relaxed">
        {edition.intro}
      </p>

      {/* Sections */}
      <div className="space-y-10">
        {edition.sections.map((section) => (
          <section key={section.category}>
            <h2 className="text-xl font-semibold text-content-primary mb-4 flex items-center gap-2">
              <span>{section.emoji}</span>
              <span className="capitalize">{section.category.replace(/-/g, ' ')}</span>
            </h2>
            <div className="space-y-4">
              {section.stories.map((story, i) => (
                <div
                  className="rounded-lg border border-border/50 bg-surface-100 p-5"
                  key={`${section.category}-${String(i)}`}
                >
                  <h3 className="font-semibold text-content-primary mb-2">
                    {story.headline}
                  </h3>
                  <p className="text-content-secondary text-sm mb-3">
                    {story.blurb}
                  </p>
                  {story.sources.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {story.sources.map((src) => (
                        <a
                          className="text-xs text-brand hover:underline"
                          href={src.url}
                          key={src.url}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          {src.label} ↗
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}
