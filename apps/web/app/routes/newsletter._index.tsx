import {
  NewsletterQueries,
  NewsletterQueriesLive,
} from '@pokedojo/db';
import { isPublishedEdition } from '@pokedojo/logic';
import { Effect } from 'effect';
import { data, Link, type LoaderFunctionArgs, useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';
import { isDevContext } from '~/lib/feature-flags.server';
import { buildMeta, SITE_URL } from '~/lib/meta';
import { runLoader } from '~/lib/run-effect';

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const program = Effect.gen(function* () {
    const queries = yield* NewsletterQueries;
    return yield* queries.listEditions();
  });

  const editions = await runLoader(
    program.pipe(Effect.provide(NewsletterQueriesLive)),
    { errorMap: { FirestoreConnectionError: 503 }, spanName: "loader.newsletter.index" },
  );

  const isPreview = isDevContext(request);
  const visible = editions.filter((edition) => isPreview || isPublishedEdition(edition));

  return data(
    { editions: visible },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } },
  );
}

export function meta() {
  return buildMeta({
    description: "PokeDojo newsletter — competitive Pokémon TCG insights delivered to your inbox.",
    title: "Newsletter",
    url: `${SITE_URL}/newsletter`,
  });
}

export default function NewsletterIndex() {
  const { editions } = useLoaderData<typeof loader>();

  return (
    <div className="max-w-4xl mx-auto py-12 px-4">
      <h1 className="text-3xl font-bold text-content-primary mb-2">Newsletter</h1>
      <p className="text-content-secondary mb-8">
        Weekly competitive Pokémon TCG insights delivered fresh.
      </p>

      {editions.length === 0 ? (
        <p className="text-content-subtle">No editions yet. Check back soon!</p>
      ) : (
        <div className="space-y-4">
          {editions.map((edition) => (
            <Link
              className="block rounded-xl border border-border/50 bg-surface-raised p-6 hover:border-brand/50 transition-colors"
              key={edition.id}
              to={`/newsletter/${edition.id}`}
            >
              <div className="flex items-center gap-3 mb-2">
                <h2 className="text-lg font-semibold text-content-primary">
                  {formatDate(edition.id)}
                </h2>
                {!isPublishedEdition(edition) && (
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-status-caution/20 text-status-caution uppercase">
                    {edition.status === 'draft' ? 'Draft' : 'Unpublished'}
                  </span>
                )}
              </div>
              <p className="text-content-secondary text-sm line-clamp-2">
                {edition.intro}
              </p>
              <div className="mt-3 flex items-center gap-4 text-xs text-content-subtle">
                <span>{edition.sections.length} sections</span>
                <span>
                  {edition.sections.reduce((acc, s) => acc + s.stories.length, 0)} stories
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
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
