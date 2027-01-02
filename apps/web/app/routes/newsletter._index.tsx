import {
  NewsletterQueries,
  NewsletterQueriesLive,
} from "@pokedojo/db";
import { isPublishedEdition } from "@pokedojo/logic";
import { Badge, EmptyState, H1, H2, H3, P, Panel } from "@pokedojo/ui";
import { Effect } from "effect";
import { ArrowRight, Newspaper } from "lucide-react";
import { data, Link, type LoaderFunctionArgs, useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { buildNewsletterArchive, formatEditionDate } from "~/features/newsletter/archive";
import { NewsletterSignupPanel } from "~/features/newsletter/NewsletterSignupPanel";
import { isDevContext } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";

export { newsletterSignupAction as action } from "~/features/newsletter/newsletter-signup-action.server";
export { newsletterSignupShouldRevalidate as shouldRevalidate } from "~/features/newsletter/newsletter-signup-revalidation";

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
    { editions: visible, isPreview },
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
  const { editions, isPreview } = useLoaderData<typeof loader>();
  const archive = buildNewsletterArchive(editions);

  return (
    <div className="container mx-auto max-w-5xl px-4 py-12 sm:px-6">
      <header className="mb-12 max-w-2xl">
        <H1>Newsletter</H1>
        <P className="mt-3">
          The Dojo Dispatch archive: weekly competitive Pokémon TCG stories, deck notes, and meta
          shifts.
        </P>
      </header>

      <section aria-labelledby="newsletter-heading" className="mb-12">
        <NewsletterSignupPanel />
      </section>

      {archive.featured === null ? (
        <EmptyState
          description="New Dojo Dispatch issues will appear here when published."
          icon={<Newspaper className="h-5 w-5" />}
          title="No issues published yet"
        />
      ) : (
        <>
          <section aria-labelledby="featured-heading" className="mb-14">
            <H2 className="mb-5 border-none pb-0 text-2xl" id="featured-heading">
              Latest issue
            </H2>
            <Link
              className="group block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              to={`/newsletter/${archive.featured.id}`}
            >
              <Panel className="transition-colors group-hover:border-brand/50">
                <div className="flex flex-wrap items-center gap-3">
                  <H3 className="text-2xl transition-colors group-hover:text-brand">
                    {formatEditionDate(archive.featured.id)}
                  </H3>
                  {isPreview && previewLabel(archive.featured) !== null ? (
                    <Badge variant="caution">{previewLabel(archive.featured)}</Badge>
                  ) : null}
                </div>
                <P className="mt-3 max-w-3xl">{archive.featured.intro}</P>
                <div className="mt-5 flex flex-wrap items-center gap-4 text-sm text-content-subtle">
                  <span>{archive.featured.sections.length} sections</span>
                  <span>{storyCount(archive.featured.sections)} stories</span>
                  <span className="ml-auto inline-flex items-center gap-2 font-medium text-brand">
                    Read the latest issue
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </span>
                </div>
              </Panel>
            </Link>
          </section>

          {archive.groups.map((group) => (
            <section aria-labelledby={`month-${group.key}`} className="mb-12" key={group.key}>
              <H2
                className="mb-5 border-none pb-0 text-2xl"
                id={`month-${group.key}`}
              >
                {group.label}
              </H2>
              <div className="grid gap-4 sm:grid-cols-2">
                {group.editions.map((edition) => (
                  <Link
                    className="group block h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    key={edition.id}
                    to={`/newsletter/${edition.id}`}
                  >
                    <Panel className="flex h-full flex-col transition-colors group-hover:border-brand/50">
                      <div className="flex flex-wrap items-center gap-3">
                        <H3 className="text-xl transition-colors group-hover:text-brand">
                          {formatEditionDate(edition.id)}
                        </H3>
                        {isPreview && previewLabel(edition) !== null ? (
                          <Badge variant="caution">{previewLabel(edition)}</Badge>
                        ) : null}
                      </div>
                      <P className="mt-2 flex-grow text-sm text-content-subtle">{edition.intro}</P>
                      <div className="mt-4 flex items-center gap-4 text-xs text-content-subtle">
                        <span>{edition.sections.length} sections</span>
                        <span>{storyCount(edition.sections)} stories</span>
                      </div>
                    </Panel>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

function previewLabel(edition: { readonly publishedAt?: string; readonly status: string }): null | string {
  if (edition.publishedAt !== undefined) return null;
  return edition.status === "draft" ? "Draft" : "Unpublished";
}

function storyCount(sections: readonly { readonly stories: readonly unknown[] }[]): number {
  return sections.reduce((total, section) => total + section.stories.length, 0);
}
