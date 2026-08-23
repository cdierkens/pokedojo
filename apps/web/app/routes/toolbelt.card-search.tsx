import type { LoaderFunctionArgs } from "react-router";

import {
  ArchetypeProfileQueriesLayer,
  CardFunctionClassifierLive,
  CardFunctionQueriesLayer,
  CardFunctionQueryParserLive,
  CardFunctionSearch,
  CardFunctionSearchLive,
  CardRepositoryLayer,
  CardSearchLive,
  EmbeddingIndexLive,
  FirestoreClientLive,
  VertexAiLive,
} from "@pokedojo/db";
import { Button, EmptyState, Input, Skeleton } from "@pokedojo/ui";
import { Effect, Layer } from "effect";
import { Loader2, Search } from "lucide-react";
import { Form, Link, useLoaderData, useLocation, useNavigation } from "react-router";

import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";

const SearchLayer = CardFunctionSearchLive.pipe(
  Layer.provide(CardFunctionQueriesLayer),
  Layer.provide(EmbeddingIndexLive),
  Layer.provide(ArchetypeProfileQueriesLayer),
  Layer.provide(CardFunctionQueryParserLive),
  Layer.provide(CardFunctionClassifierLive),
  Layer.provide(CardRepositoryLayer),
  Layer.provide(CardSearchLive),
  Layer.provide(VertexAiLive),
  Layer.provide(FirestoreClientLive),
);

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("card-search", request);
  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim() ?? "";

  if (q === "") return { q, results: [] };

  const program = Effect.gen(function* () {
    const search = yield* CardFunctionSearch;
    return yield* search.search({ limit: 25, text: q });
  });

  const results = await runLoader(program.pipe(Effect.provide(SearchLayer)), {
    spanName: "loader.card-search",
  });

  return { q, results };
}

export function meta() {
  return buildMeta({
    description: "Search the Standard card pool by function — find heal, acceleration, disruption, and more.",
    title: "Card Search",
    url: `${SITE_URL}/toolbelt/card-search`,
  });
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
  const { q, results } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const location = useLocation();
  const isSearching = navigation.state === "loading" && navigation.location?.search !== location.search;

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
              {results.length} {results.length === 1 ? "result" : "results"} for “{q}”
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
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <Link
                        className="text-lg font-semibold hover:text-brand"
                        to={`/toolbelt/card-search?q=${encodeURIComponent(r.name)}`}
                      >
                        {r.name}
                      </Link>
                      <span className="ml-2 text-sm text-content-subtle">
                        {r.cardId} · {r.setName}
                      </span>
                    </div>
                    <span className="text-sm text-content-subtle">
                      score {r.score.toFixed(2)}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-2">
                    {primary ? (
                      <span className="rounded-full bg-brand/15 px-2.5 py-0.5 text-sm font-medium text-brand">
                        ★ {primary.function}
                        {primary.target ? ` → ${primary.target}` : ""}
                        <span className="ml-1 text-brand/70">({SOURCE_LABEL[primary.source] ?? primary.source})</span>
                      </span>
                    ) : null}
                    {secondary.map((e, i) => (
                      <span className="rounded-full bg-surface-sunken px-2.5 py-0.5 text-sm text-content-subtle" key={`${e.function}-${i}`}>
                        {e.function}
                        {e.target ? ` → ${e.target}` : ""}
                      </span>
                    ))}
                  </div>

                  {r.matchedArchetypes.length > 0 ? (
                    <p className="mt-2 text-sm text-content-subtle">
                      in {r.matchedArchetypes.map((a) => `${a.archetype} ${Math.round(a.inclusion * 100)}%`).join(", ")}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
