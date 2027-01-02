import type { LoaderFunctionArgs } from "react-router";

import {
  NewsletterQueries,
  NewsletterQueriesLive,
} from "@pokedojo/db";
import { highlightVerb } from "@pokedojo/db/newsletter-verb";
import { isPublishedEdition } from "@pokedojo/logic";
import { Badge, H1, H2, H3, H4, P, Panel } from "@pokedojo/ui";
import { Effect } from "effect";
import { data, Link, useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { findAdjacentPublishedEditions, formatEditionDate } from "~/features/newsletter/archive";
import { NewsletterSignupPanel } from "~/features/newsletter/NewsletterSignupPanel";
import { isDevContext } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";

export { newsletterSignupAction as action } from "~/features/newsletter/newsletter-signup-action.server";
export { newsletterSignupShouldRevalidate as shouldRevalidate } from "~/features/newsletter/newsletter-signup-revalidation";

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/newsletter", label: "Back to newsletter" }} />;
}

export async function loader({ params, request }: LoaderFunctionArgs) {
  const editionId = params.editionId;
  if (!editionId) {
    return Promise.reject(new Response("Edition ID required", { status: 400 }));
  }

  const program = Effect.gen(function* () {
    const queries = yield* NewsletterQueries;
    return yield* Effect.all([
      queries.getEdition(editionId),
      queries.listEditions(),
    ]);
  });

  const [edition, editions] = await runLoader(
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

  const isPreview = isDevContext(request);
  if (!isPublishedEdition(edition) && !isPreview) {
    // eslint-disable-next-line no-restricted-syntax -- React Router requires throwing Response for route-level 404s
    throw new Response("Not Found", { status: 404 });
  }

  const adjacent = findAdjacentPublishedEditions(editions, edition.id);
  return data(
    {
      edition,
      isPreview,
      nextEdition: adjacent.next,
      previousEdition: adjacent.previous,
    },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } },
  );
}

export function meta({ loaderData }: { loaderData: undefined | { edition: { id: string } } }) {
  if (!loaderData) return [{ title: "Newsletter | PokeDojo" }];
  return buildMeta({
    description: `PokeDojo weekly newsletter edition — competitive Pokémon TCG meta updates and strategy tips.`,
    title: `Newsletter — ${formatEditionDate(loaderData.edition.id)}`,
    url: `${SITE_URL}/newsletter/${loaderData.edition.id}`,
  });
}

export default function NewsletterDetail() {
  const { edition, isPreview, nextEdition, previousEdition } = useLoaderData<typeof loader>();
  const previewText = isPreview && !isPublishedEdition(edition)
    ? (edition.status === "draft" ? "Draft" : "Unpublished")
    : null;

  return (
    <div className="container mx-auto max-w-4xl px-4 py-12 sm:px-6">
      <div className="mb-8">
        <Link
          className="mb-4 inline-flex rounded-sm text-sm font-medium text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          to="/newsletter"
        >
          ← All editions
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <H1>{formatEditionDate(edition.id)}</H1>
          {previewText !== null ? <Badge variant="caution">{previewText}</Badge> : null}
        </div>
      </div>

      <P className="mb-10 text-lg">{edition.intro}</P>

      <div className="space-y-10">
        {edition.sections.map((section) => (
          <section key={section.category}>
            <H2 className="mb-4 flex items-center gap-2 border-none pb-0 text-xl">
              <span>{section.emoji}</span>
              <span className="capitalize">{section.category.replace(/-/g, " ")}</span>
            </H2>
            <div className="space-y-4">
              {section.stories.map((story, index) => {
                const sourceByUrl = new Map(
                  story.sources.map((source) => [source.url.toLowerCase(), source]),
                );
                const highlightSources = (story.highlights ?? [])
                  .map((highlight) => sourceByUrl.get(highlight.url.toLowerCase()))
                  .filter((source): source is typeof story.sources[number] => source !== undefined);
                const highlightUrlSet = new Set(
                  highlightSources.map((source) => source.url.toLowerCase()),
                );
                const supportingSources = story.sources.filter(
                  (source) => !highlightUrlSet.has(source.url.toLowerCase()),
                );

                return (
                  <Panel key={`${section.category}-${String(index)}`}>
                    <H3 className="mb-2 text-lg">{story.headline}</H3>
                    <P className="mb-4 text-sm">{story.blurb}</P>

                    {highlightSources.length > 0 ? (
                      <div className="flex flex-col gap-3">
                        {highlightSources.map((source) => (
                          <a
                            className="block rounded-md border border-border/40 bg-surface-subdued/50 p-4 transition-colors hover:border-brand hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            href={source.url}
                            key={source.url}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            <H4 className="mb-1.5 leading-snug text-brand hover:underline">
                              {source.title ?? source.label}
                            </H4>
                            <p className="text-xs uppercase tracking-wide text-content-subtle">
                              {highlightVerb(source.label)} on {source.label} ↗
                            </p>
                          </a>
                        ))}
                      </div>
                    ) : null}

                    {supportingSources.length > 0 ? (
                      <div className="mt-4">
                        {highlightSources.length > 0 ? (
                          <p className="mb-2 text-xs uppercase tracking-wide text-content-subtle">
                            More coverage
                          </p>
                        ) : null}
                        <div className="flex flex-col gap-2">
                          {supportingSources.map((source) => (
                            <a
                              className="block rounded-md border border-border/30 bg-surface-subdued/50 px-3 py-2 transition-colors hover:border-brand/60 hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              href={source.url}
                              key={source.url}
                              rel="noopener noreferrer"
                              target="_blank"
                            >
                              <p className="mb-0.5 text-sm leading-snug text-brand hover:underline">
                                {source.title ?? source.label}
                              </p>
                              <p className="text-xs uppercase tracking-wide text-content-subtle">
                                {highlightVerb(source.label)} on {source.label} ↗
                              </p>
                            </a>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </Panel>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <section aria-labelledby="newsletter-heading" className="mt-12">
        <NewsletterSignupPanel />
      </section>

      {previousEdition !== null || nextEdition !== null ? (
        <nav
          aria-label="Issue navigation"
          className="mt-12 grid gap-4 border-t border-border/30 pt-8 sm:grid-cols-2"
        >
          {previousEdition !== null ? (
            <Link
              className="group block h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              to={`/newsletter/${previousEdition.id}`}
            >
              <Panel className="h-full transition-colors group-hover:border-brand/50">
                <span className="block text-xs font-medium uppercase tracking-wide text-content-subtle">
                  Previous issue
                </span>
                <span className="mt-1 block font-semibold text-content-primary transition-colors group-hover:text-brand">
                  {formatEditionDate(previousEdition.id)}
                </span>
              </Panel>
            </Link>
          ) : null}
          {nextEdition !== null ? (
            <Link
              className="group block h-full rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:col-start-2 sm:text-right"
              to={`/newsletter/${nextEdition.id}`}
            >
              <Panel className="h-full transition-colors group-hover:border-brand/50">
                <span className="block text-xs font-medium uppercase tracking-wide text-content-subtle">
                  Next issue
                </span>
                <span className="mt-1 block font-semibold text-content-primary transition-colors group-hover:text-brand">
                  {formatEditionDate(nextEdition.id)}
                </span>
              </Panel>
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
