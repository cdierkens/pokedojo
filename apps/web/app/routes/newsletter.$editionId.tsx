import type { LoaderFunctionArgs } from 'react-router';

import {
  NewsletterQueries,
  NewsletterQueriesLive,
} from '@pokedojo/db';
import { highlightVerb } from '@pokedojo/db/newsletter-verb';
import { Effect } from 'effect';
import { Link, useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';
import { isDevContext } from '~/lib/feature-flags.server';
import { buildMeta, SITE_URL } from '~/lib/meta';
import { runLoader } from '~/lib/run-effect';

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/newsletter", label: "Back to newsletter" }} />;
}

export async function loader({ params, request }: LoaderFunctionArgs) {
  const editionId = params.editionId;
  if (!editionId) {
    return Promise.reject(new Response('Edition ID required', { status: 400 }));
  }

  const program = Effect.gen(function* () {
    const queries = yield* NewsletterQueries;
    return yield* queries.getEdition(editionId);
  });

  const edition = await runLoader(
    program.pipe(Effect.provide(NewsletterQueriesLive)),
    {
      errorMap: {
        EditionNotFoundError: 404,
        FirestoreConnectionError: 503,
      },
      spanName: "loader.newsletter.edition",
    },
  );

  // Hide draft editions in production
  if (edition.status === 'draft' && !isDevContext(request)) {
    // eslint-disable-next-line no-restricted-syntax -- React Router requires throwing Response for route-level 404s
    throw new Response("Not Found", { status: 404 });
  }

  return { edition };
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
              {section.stories.map((story, i) => {
                const highlightUrlSet = new Set(
                  (story.highlights ?? []).map((h) => h.url.toLowerCase()),
                );
                const highlightSources = story.sources.filter((s) =>
                  highlightUrlSet.has(s.url.toLowerCase()),
                );
                const supportingSources = story.sources.filter(
                  (s) => !highlightUrlSet.has(s.url.toLowerCase()),
                );

                return (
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

                    {highlightSources.length > 0 && (
                      <div className="flex flex-col gap-2 mt-3">
                        {highlightSources.map((src) => (
                          <a
                            className="text-sm text-brand font-medium hover:underline"
                            href={src.url}
                            key={src.url}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            <span className="text-content-muted mr-1.5">
                              {highlightVerb(src.label)} →
                            </span>
                            {src.title ?? src.label}
                            <span className="text-content-muted ml-1.5">
                              · {src.label} ↗
                            </span>
                          </a>
                        ))}
                      </div>
                    )}

                    {supportingSources.length > 0 && (
                      <div className="mt-3">
                        {highlightSources.length > 0 && (
                          <p className="text-xs uppercase tracking-wide text-content-muted mb-1.5">
                            More coverage
                          </p>
                        )}
                        <div className="flex flex-col gap-1">
                          {supportingSources.map((src) => (
                            <a
                              className="text-sm text-content-tertiary hover:text-brand hover:underline"
                              href={src.url}
                              key={src.url}
                              rel="noopener noreferrer"
                              target="_blank"
                            >
                              {src.title ?? src.label} — {src.label} ↗
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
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
