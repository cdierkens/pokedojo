import type { LoaderFunctionArgs } from "react-router";

import { CardFunctionSearch, CardFunctionSearchLive } from "@pokedojo/db";
import { hasAnyFacet, unionFacets } from "@pokedojo/logic";
import { Badge, Button, CardFace, EmptyState, Input, Skeleton } from "@pokedojo/ui";
import { Effect } from "effect";
import { Loader2, Search } from "lucide-react";
import { Form, redirect, useLoaderData, useNavigation } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { facetsToParams, parseSearchParams } from "~/features/card-search/facet-params";
import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/toolbelt", label: "Back to Toolbelt" }} />;
}

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("card-search", request);
  const url = new URL(request.url);
  const state = parseSearchParams(url.searchParams);
  const { facets, format, materialized, q } = state;

  if (q === "" && !hasAnyFacet(facets)) {
    return { facets: facetsToParams(facets).toString(), format, q, results: [], totalMatching: 0 };
  }

  const program = Effect.gen(function* () {
    const search = yield* CardFunctionSearch;
    return yield* search.search({ facets, facetsMaterialized: materialized, format, limit: 25, text: q });
  });

  const response = await runLoader(program.pipe(Effect.provide(CardFunctionSearchLive)), {
    errorMap: { FormatNotPopulatedError: 422 },
    spanName: "loader.card-search",
  });

  // Parse once: fold the parser's facets into the URL and mark it materialized
  // so reload/back/share never re-parse (and never re-pay Gemini).
  if (!materialized && q !== "") {
    const merged = facetsToParams(unionFacets(facets, response.parsedFacets));
    merged.set("q", q);
    merged.set("format", format);
    merged.set("m", "1");
    merged.sort();
    if (merged.toString() !== sortedParams(url.searchParams)) {
      return redirect(`${url.pathname}?${merged.toString()}`);
    }
  }

  return {
    facets: facetsToParams(unionFacets(facets, response.parsedFacets)).toString(),
    format,
    q,
    results: response.results,
    totalMatching: response.totalMatching,
  };
}

export function meta() {
  return buildMeta({
    description: "Search the Standard card pool by function — find heal, acceleration, disruption, and more.",
    title: "Card Search",
    url: `${SITE_URL}/toolbelt/card-search`,
  });
}

function sortedParams(params: URLSearchParams): string {
  const copy = new URLSearchParams(params);
  copy.sort();
  return copy.toString();
}

const SOURCE_LABEL: Record<string, string> = {
  ability: "Ability",
  attack: "Attack",
  energy: "Energy",
  item: "Item",
  pokemon: "Pokémon",
  stadium: "Stadium",
  supporter: "Supporter",
  tool: "Tool",
};

export default function CardSearchRoute() {
  const { q, results, totalMatching } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const isSearching = navigation.state === "loading" && navigation.formMethod === "GET";

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">
          <Search className="inline-block mr-2 h-7 w-7 text-brand" />
          Card Search
        </h1>
        <p className="mt-2 text-content-subtle text-lg">
          Search the card pool by function — ask for healers, accelerators, disruption, and more.
        </p>
      </div>

      <Form className="flex gap-2" method="get" replace>
        <Input
          className="h-12 text-lg"
          defaultValue={q}
          disabled={isSearching}
          key={q}
          name="q"
          placeholder='e.g. "what accelerates energy for three colors", "heal a big ex"'
          type="text"
        />
        <Button className="h-12 shrink-0" isLoading={isSearching} size="lg" type="submit">
          {isSearching ? null : <Search className="h-4 w-4" />}
          Search
        </Button>
      </Form>

      {isSearching ? (
        <div className="mt-8 space-y-3" role="status">
          <div className="flex items-center gap-2 text-sm text-content-subtle">
            <Loader2 className="h-4 w-4 animate-spin" />
            Searching…
          </div>
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : (
        <>
          {q !== "" && results.length > 0 ? (
            <p className="mt-8 text-sm text-content-subtle">
              {totalMatching > results.length ? `Top ${results.length} of ${totalMatching} results` : `${totalMatching} ${totalMatching === 1 ? "result" : "results"}`} for “{q}”
            </p>
          ) : null}

          {q !== "" && results.length === 0 ? (
            <EmptyState
              className="py-8"
              description="Try a different phrasing or a more specific function."
              icon={<Search className="h-5 w-5" />}
              title={`No matches for “${q}”`}
            />
          ) : null}

          <ul className={results.length > 0 ? "mt-4 space-y-3" : "space-y-3"}>
            {results.map((r) => {
              const primary = r.matchedEntries.find((e) => e.primary) ?? r.matchedEntries[0];
              const secondary = r.matchedEntries.filter((e) => e !== primary);
              return (
                <li className="rounded-xl border border-border/50 bg-surface-raised p-5" key={r.cardId}>
                  <CardFace card={r.card} />

                  <div className="mt-3 flex flex-col items-end gap-1.5">
                    <div className="flex flex-wrap justify-end gap-2">
                      {primary ? (
                        <Badge variant="brand">
                          ★ {primary.function}
                          {primary.target ? ` → ${primary.target}` : ""}
                          <span className="opacity-70">({SOURCE_LABEL[primary.source] ?? primary.source})</span>
                        </Badge>
                      ) : null}
                      {secondary.map((e, i) => (
                        <Badge key={`${e.function}-${i}`} variant="secondary">
                          {e.function}
                          {e.target ? ` → ${e.target}` : ""}
                        </Badge>
                      ))}
                    </div>

                    {r.playRate > 0 ? (
                      <p className="text-sm text-content-subtle">
                        in ~{Math.round(r.playRate * 100)}% of decks
                      </p>
                    ) : null}

                    {r.matchedArchetypes.length > 0 ? (
                      <p className="text-sm text-content-subtle">
                        in {r.matchedArchetypes.map((a) => `${a.archetype} ${Math.round(a.inclusion * 100)}%`).join(", ")}
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
