import type { GlossaryDoc } from "@pokedojo/types";
import type { LoaderFunctionArgs } from "react-router";

import { GlossaryQueries, GlossaryQueriesLive } from "@pokedojo/db";
import { GlossaryConceptWithFrequency, searchGlossary } from "@pokedojo/logic";
import {
  Button, EmptyState, H1, H2,
  H4, Input, P
} from "@pokedojo/ui";
import { Effect } from "effect";
import { ArrowRight, BookOpen, Hash, Search } from "lucide-react";
import { data, Link, useLoaderData, useSearchParams } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}

export function meta() {
  return buildMeta({
    description: "Complete glossary of Pokémon TCG terms, mechanics, and competitive strategy vocabulary.",
    title: "Glossary",
    url: `${SITE_URL}/academy/glossary`,
  });
}


function categoryToDisplayLabel(cat: string | undefined): "Advanced Logic" | "Game State" | "Resource Management" | "Strategy" {
  switch (cat) {
    case "card-verb": return "Advanced Logic";
    case "format": return "Resource Management";
    case "mechanic": return "Game State";
    case "slang": return "Strategy";
    default: return "Strategy";
  }
}

/** Map Firestore GlossaryDoc to the existing UI shape */
function toConceptWithFrequency(doc: GlossaryDoc): GlossaryConceptWithFrequency {
  // The old GlossaryConcept uses discipline categories ("Game State", "Strategy", etc.)
  // Map discipline if present, otherwise derive from categories array.
  const category = doc.discipline ?? categoryToDisplayLabel(doc.categories[0]);
  return {
    aliases: doc.aliases,
    category,
    definition: doc.definition,
    frequency: doc.frequency,
    id: doc.id,
    name: doc.name,
    related: doc.related ?? [],
    weight: doc.weight,
  };
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireFlag("academy", request);
  const url = new URL(request.url);
  const query = url.searchParams.get("q") || "";

  const program = Effect.gen(function* () {
    const glossary = yield* GlossaryQueries;
    return yield* glossary.list({ minConfidence: "verified" });
  });

  const allDocs = await runLoader(
    program.pipe(Effect.provide(GlossaryQueriesLive)),
    { errorMap: { FirestoreConnectionError: 503 }, spanName: "loader.glossary" },
  );

  const filteredConcepts = searchGlossary(allDocs.map(toConceptWithFrequency), query);

  return data(
    { concepts: filteredConcepts, query },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } },
  );
};

export default function Glossary() {
  const { concepts, query } = useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-brand/30">
      <main className="container mx-auto max-w-6xl px-6 py-12">
        {/* Hero Section */}
        <div className="mb-16 flex flex-col gap-6 text-center md:text-left">
          <div className="inline-flex items-center gap-2 self-center rounded-full bg-surface-raised px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-content-subtle border border-border/50 md:self-start">
            <BookOpen className="h-3 w-3 text-brand" />
            TCG Strategic Intelligence
          </div>
          <H1 className="max-w-3xl">The Developer's <span className="text-brand underline decoration-brand/30">Glossary.</span></H1>
          <P className="max-w-2xl text-lg opacity-80">
            Translating competitive TCG slang into actionable game logic. Map the state, execute the sequence, secure the checkmate.
          </P>

          <div className="relative mt-4 max-w-2xl">
            <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-content-subtle" />
            <Input
              className="h-14 pl-12 text-lg"
              defaultValue={query}
              key={query}
              onChange={(e) => {
                const q = e.target.value;
                setSearchParams((prev) => {
                  if (q) prev.set("q", q);
                  else prev.delete("q");
                  return prev;
                }, { replace: true });
              }}
              placeholder="Search concepts, aliases, or strategic rules..."
              type="text"
            />
          </div>
        </div>

        {/* Glossary Grid */}
        <div className="grid gap-12 lg:grid-cols-[1fr_280px]">
          <div className="space-y-16">
            {concepts.map((concept) => (
              <section
                className="scroll-mt-24 group"
                id={concept.id}
                key={concept.id}
              >
                <div className="mb-6 flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Hash className="h-6 w-6 text-brand/40 transition-colors group-hover:text-brand" />
                      <H2 className="border-none pb-0 text-3xl">{concept.name}</H2>
                    </div>
                    <span className="rounded-full bg-surface-sunken px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-content-subtle border border-border/50">
                      {concept.category}
                    </span>
                  </div>

                  {concept.aliases.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-bold uppercase text-content-subtle">Also known as:</span>
                      {concept.aliases.map((alias: string) => (
                        <span className="rounded bg-brand/10 px-2 py-0.5 text-[11px] font-medium text-brand border border-brand/20" key={alias}>
                          {alias}
                        </span>
                      ))}
                    </div>
                  )}

                  {concept.frequency !== undefined && concept.frequency > 0 && (
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold uppercase text-content-subtle">Frequency:</span>
                      <span className="rounded bg-surface-sunken px-2 py-0.5 text-[11px] font-medium text-content-secondary border border-border/50">
                        {concept.frequency} mentions
                      </span>
                    </div>
                  )}
                </div>

                <div className="prose prose-invert max-w-none">
                  <P>{concept.definition}</P>
                </div>

                {concept.related.length > 0 && (
                  <div className="mt-8 border-t border-border/30 pt-6">
                    <span className="mb-4 block text-[10px] font-bold uppercase tracking-widest text-content-subtle">Related Concepts</span>
                    <div className="flex flex-wrap gap-4">
                      {concept.related.map((relatedId: string) => (
                        <Link
                          className="flex items-center gap-2 text-sm font-medium text-brand hover:underline"
                          key={relatedId}
                          to={`#${relatedId}`}
                        >
                          {relatedId.split('_').map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            ))}

            {concepts.length === 0 && (
              <EmptyState
                action={
                  <Button onClick={() => setSearchParams({})} variant="brand">
                    Clear Search
                  </Button>
                }
                className="border-2 border-dashed border-border/50 rounded-2xl bg-surface-subdued"
                description={
                  <>We couldn&apos;t find any results matching &ldquo;{query}&rdquo;. Try a different term or browse the categories.</>
                }
                icon={<Search className="h-6 w-6" />}
                title="No concepts found"
              />
            )}
          </div>

          {/* Sidebar / Navigation */}
          <aside className="hidden lg:block">
            <div className="sticky top-28 space-y-8">
              <div>
                <span className="mb-4 block text-[10px] font-bold uppercase tracking-widest text-content-subtle">On this page</span>
                <nav className="space-y-2 border-l border-border/50">
                  {concepts.map((concept) => (
                    <Link
                      className="block border-l-2 border-transparent pl-4 text-sm text-content-secondary transition-all hover:text-brand hover:border-brand/30"
                      key={concept.id}
                      to={`#${concept.id}`}
                    >
                      {concept.name}
                    </Link>
                  ))}
                </nav>
              </div>

              <div className="rounded-xl bg-surface-raised p-6 border border-border/50 shadow-sm">
                <H4 className="mb-2 text-sm">Strategic Layer</H4>
                <P className="text-xs leading-relaxed mb-4">
                  The Dojo organizes terms by their logical impact on the game state.
                </P>
                <ul className="space-y-3">
                  {['Game State', 'Strategy', 'Advanced Logic', 'Resource Management'].map(cat => (
                    <li className="flex items-center gap-2 text-[11px] font-bold text-content-subtle uppercase tracking-wider" key={cat}>
                      <div className="h-1.5 w-1.5 rounded-full bg-brand" />
                      {cat}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
