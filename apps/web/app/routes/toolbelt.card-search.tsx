import type { LoaderFunctionArgs } from "react-router";

import {
  ArchetypeProfileQueriesLayer,
  CardFunctionClassifierLive,
  CardFunctionQueriesLayer,
  CardFunctionQueryParserLive,
  CardFunctionSearch,
  CardFunctionSearchLive,
  CardSearchLive,
  EmbeddingIndexLive,
  FirestoreClientLive,
  VertexAiLive,
} from "@pokedojo/db";
import { EmptyState, Input } from "@pokedojo/ui";
import { Effect, Layer } from "effect";
import { Search } from "lucide-react";
import { Link, useLoaderData, useSearchParams } from "react-router";

import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";

const SearchLayer = CardFunctionSearchLive.pipe(
  Layer.provide(CardFunctionQueriesLayer),
  Layer.provide(EmbeddingIndexLive),
  Layer.provide(ArchetypeProfileQueriesLayer),
  Layer.provide(CardFunctionQueryParserLive),
  Layer.provide(CardFunctionClassifierLive),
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
  const [, setSearchParams] = useSearchParams();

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

      <Input
        className="h-12 text-lg"
        defaultValue={q}
        key={q}
        onChange={(e) => {
          const value = e.target.value;
          setSearchParams((prev) => {
            if (value) prev.set("q", value);
            else prev.delete("q");
            return prev;
          }, { replace: true });
        }}
        placeholder='e.g. "what accelerates energy for three colors", "heal a big ex"'
        type="text"
      />

      {q !== "" && results.length === 0 ? (
        <EmptyState
          className="py-8"
          description="Try a different phrasing or a more specific function."
          icon={<Search className="h-5 w-5" />}
          title={`No matches for “${q}”`}
        />
      ) : null}

      <ul className="mt-8 space-y-3">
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
    </div>
  );
}
