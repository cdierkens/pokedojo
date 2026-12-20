import type { LoaderFunctionArgs } from 'react-router';

import {
  NewsletterQueries,
  NewsletterQueriesLive,
} from '@pokedojo/db';
import { highlightVerb } from '@pokedojo/db/newsletter-verb';
import { isPublishedEdition } from '@pokedojo/logic';
import { Effect } from 'effect';
import { data, Link, useLoaderData } from 'react-router';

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
        FirestoreDecodeError: 404,
      },
      spanName: "loader.newsletter.edition",
    },
  );

  if (!isPublishedEdition(edition) && !isDevContext(request)) {
    // eslint-disable-next-line no-restricted-syntax -- React Router requires throwing Response for route-level 404s
    throw new Response("Not Found", { status: 404 });
  }

  return data(
    { edition },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } },
  );
}

export function meta({ loaderData }: { loaderData: undefined | { edition: { id: string } } }) {
  if (!loaderData) return [{ title: "Newsletter | PokeDojo" }];
  return buildMeta({
    description: `PokeDojo weekly newsletter edition — competitive Pokémon TCG meta updates and strategy tips.`,
    title: `Newsletter — ${formatDate(loaderData.edition.id)}`,
    url: `${SITE_URL}/newsletter/${loaderData.edition.id}`,
  });
}

export default function NewsletterDetail() {
  const { edition } = useLoaderData<typeof loader>();

  return (
    <div className="max-w-4xl mx-auto py-12 px-4">
      {/* Header */}
      <div className="mb-8">
        <Link
          className="text-sm text-content-subtle hover:text-brand transition-colors mb-4 inline-block"
          to="/newsletter"
        >
          ← All editions
        </Link>
        <div className="flex items-center gap-3">
          <h1 className="text-3xl font-bold text-content-primary">
            {formatDate(edition.id)}
          </h1>
          {!isPublishedEdition(edition) && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-status-caution/20 text-status-caution uppercase">
              {edition.status === 'draft' ? 'Draft' : 'Unpublished'}
            </span>
          )}
          {edition.status === 'sent' && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-status-positive/20 text-status-positive uppercase">
              Sent
            </span>
          )}
          {edition.status === 'sending' && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-status-info/20 text-status-info uppercase">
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
                const sourceByUrl = new Map(
                  story.sources.map((s) => [s.url.toLowerCase(), s]),
                );
                const highlightSources = (story.highlights ?? [])
                  .map((h) => sourceByUrl.get(h.url.toLowerCase()))
                  .filter((s): s is typeof story.sources[number] => s !== undefined);
                const highlightUrlSet = new Set(
                  highlightSources.map((s) => s.url.toLowerCase()),
                );
                const supportingSources = story.sources.filter(
                  (s) => !highlightUrlSet.has(s.url.toLowerCase()),
                );

                return (
                  <div
                    className="rounded-lg border border-border/50 bg-surface-raised p-5"
                    key={`${section.category}-${String(i)}`}
                  >
                    <h3 className="font-semibold text-content-primary mb-2">
                      {story.headline}
                    </h3>
                    <p className="text-content-secondary text-sm mb-4">
                      {story.blurb}
                    </p>

                    {highlightSources.length > 0 && (
                      <div className="flex flex-col gap-3">
                        {highlightSources.map((src) => (
                          <a
                            className="block rounded-md border border-border/40 bg-surface-50 p-4 transition hover:border-brand hover:bg-surface-raised"
                            href={src.url}
                            key={src.url}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            <h4 className="font-semibold text-brand mb-1.5 leading-snug hover:underline">
                              {src.title ?? src.label}
                            </h4>
                            <p className="text-xs uppercase tracking-wide text-content-subtle">
                              {highlightVerb(src.label)} on {src.label} ↗
                            </p>
                          </a>
                        ))}
                      </div>
                    )}

                    {supportingSources.length > 0 && (
                      <div className="mt-4">
                        {highlightSources.length > 0 && (
                          <p className="text-xs uppercase tracking-wide text-content-subtle mb-2">
                            More coverage
                          </p>
                        )}
                        <div className="flex flex-col gap-2">
                          {supportingSources.map((src) => (
                            <a
                              className="block rounded-md border border-border/30 bg-surface-subdued/50 px-3 py-2 transition hover:border-brand/60 hover:bg-surface-raised"
                              href={src.url}
                              key={src.url}
                              rel="noopener noreferrer"
                              target="_blank"
                            >
                              <p className="text-sm text-brand mb-0.5 leading-snug hover:underline">
                                {src.title ?? src.label}
                              </p>
                              <p className="text-[10px] uppercase tracking-wide text-content-subtle">
                                {highlightVerb(src.label)} on {src.label} ↗
                              </p>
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
