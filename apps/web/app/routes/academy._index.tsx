import { H1, H2, P } from "@pokedojo/ui";
import { ArrowRight, BookOpen } from "lucide-react";
import { type LoaderFunctionArgs } from "react-router";
import { data, Link, useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";

const GUIDES = [
  {
    chapters: 11,
    description: "How to construct a competitive deck — card roles, ratios, structure, and testing.",
    icon: "🔨",
    slug: "build",
    title: "Build",
  },
  {
    chapters: 7,
    description: "How to read and adapt to the metagame — meta literacy, matchups, and teching.",
    icon: "📊",
    slug: "learn",
    title: "Learn",
  },
  {
    chapters: 7,
    description: "How to execute in matches — sequencing, prize mapping, and resource management.",
    icon: "⚔️",
    slug: "play",
    title: "Play",
  },
] as const;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireFlag("academy", request);
  return data(
    { guides: GUIDES },
    { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
  );
};

export default function AcademyIndex() {
  const { guides } = useLoaderData<typeof loader>();

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-brand/30">
      <main className="container mx-auto max-w-6xl px-6 py-12">
        <div className="mb-16 flex flex-col gap-6 text-center md:text-left">
          <div className="inline-flex items-center gap-2 self-center rounded-full bg-surface-raised px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-content-subtle border border-border/50 md:self-start">
            <BookOpen className="h-3 w-3 text-brand" />
            Free Guides
          </div>
          <H1 className="max-w-3xl">The <span className="text-brand underline decoration-brand/30">Academy.</span></H1>
          <P className="max-w-2xl text-lg opacity-80">
            Three guides that teach the skills behind competitive Pokémon TCG — from building your first deck to closing out tournaments.
          </P>
        </div>

        <div className="grid gap-8 md:grid-cols-3">
          {guides.map((guide) => (
            <Link
              className="group flex flex-col rounded-xl border border-border/50 bg-surface-raised p-8 transition-all hover:border-brand/50 hover:shadow-lg hover:shadow-brand/5"
              key={guide.slug}
              to={`/academy/${guide.slug}`}
            >
              <span className="mb-4 text-4xl">{guide.icon}</span>
              <H2 className="mb-3 border-none pb-0 text-2xl group-hover:text-brand transition-colors">
                {guide.title}
              </H2>
              <P className="mb-6 flex-grow text-sm opacity-80">
                {guide.description}
              </P>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-content-subtle">
                  {guide.chapters} chapters
                </span>
                <div className="flex items-center gap-2 text-sm font-medium text-brand">
                  Start Guide
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </div>
              </div>
            </Link>
          ))}
        </div>
        {/* Glossary Link */}
        <div className="mt-16 border-t border-border/30 pt-12">
          <Link
            className="group flex items-center justify-between rounded-xl border border-border/50 bg-surface-raised p-8 transition-all hover:border-brand/50 hover:shadow-lg hover:shadow-brand/5"
            to="/academy/glossary"
          >
            <div className="flex items-center gap-6">
              <span className="text-4xl">📖</span>
              <div>
                <H2 className="border-none pb-0 text-2xl group-hover:text-brand transition-colors">
                  Glossary
                </H2>
                <P className="mt-1 text-sm opacity-80">
                  Every competitive term defined — searchable reference for the language of competitive TCG.
                </P>
              </div>
            </div>
            <ArrowRight className="h-5 w-5 text-brand transition-transform group-hover:translate-x-1" />
          </Link>
        </div>
      </main>
    </div>
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}

export function meta() {
  return buildMeta({
    description: "Free competitive Pokémon TCG guides — learn to build decks, read the meta, and execute in matches.",
    title: "Academy",
    url: `${SITE_URL}/academy`,
  });
}
