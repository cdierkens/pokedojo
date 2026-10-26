import type { FacetKey, FacetSpec, Ruleset } from "@pokedojo/logic";
import type { LoaderFunctionArgs } from "react-router";

import { CardFunctionSearch, CardFunctionSearchLive } from "@pokedojo/db";
import { hasAnyFacet, RULESETS, shadowedKeys } from "@pokedojo/logic";
import { Badge, Button, CardFace, EmptyState, Field, FilterChip, Input, ResultCount, Select, Skeleton } from "@pokedojo/ui";
import { Effect } from "effect";
import { Loader2, Search, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import { Form, redirect, useLoaderData, useNavigate, useNavigation } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { facetChips, removeFacetChip } from "~/features/card-search/facet-chips";
import { facetsToParams, parseFacetParams, parseSearchParams, searchUrl, TEXT_PREFIX } from "~/features/card-search/facet-params";
import { FilterDialog } from "~/features/card-search/FilterDialog";
import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/toolbelt", label: "Back to Toolbelt" }} />;
}

const ROUTE_PATH = "/toolbelt/card-search";
const NO_COUNT = { results: [], textFacets: {}, totalMatching: undefined } as const;

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("card-search", request);
  const url = new URL(request.url);
  const state = parseSearchParams(url.searchParams);
  const { facets, freeTextForVector, materialized, q, ruleset, textFacets, tilt } = state;
  // `count=1` is the dialog's live footer count: no redirect, no results.
  const countOnly = url.searchParams.get("count") === "1";

  if (q === "" && !hasAnyFacet(facets) && !hasAnyFacet(textFacets)) {
    return {
      facets: facetsToParams(facets).toString(),
      freeTextForVector,
      q,
      results: [],
      ruleset,
      textFacets: facetsToParams(textFacets, TEXT_PREFIX).toString(),
      tilt,
      totalMatching: 0,
    };
  }

  const program = Effect.gen(function* () {
    const search = yield* CardFunctionSearch;
    return yield* search.search({
      facets,
      facetsMaterialized: materialized || countOnly,
      ruleset,
      ...(materialized || countOnly ? { freeTextForVector, tilt } : {}),
      limit: countOnly ? 0 : 25,
      text: q,
      textFacets,
    });
  });

  // A background count must never take the page to the error boundary.
  const guarded = countOnly
    ? program.pipe(
        Effect.catchTags({
          CardFunctionSearchError: (error) => Effect.logWarning("card-search count failed", error).pipe(Effect.as(NO_COUNT)),
          RulesetNotPopulatedError: (error) => Effect.logWarning("card-search count failed", error).pipe(Effect.as(NO_COUNT)),
        }),
      )
    : program;
  const response = await runLoader(guarded.pipe(Effect.provide(CardFunctionSearchLive)), {
    errorMap: { RulesetNotPopulatedError: 422 },
    spanName: "loader.card-search",
  });

  // Parse once: fold the query's facets into the URL under the `p` namespace and
  // mark it materialized, so reload/back/share never re-parse (and never re-pay
  // Gemini). They stay separate from the clicked facets because a new query must
  // drop them while keeping the clicks.
  if (!countOnly && !materialized && q !== "") {
    const parsedTilt = "parsedTilt" in response ? response.parsedTilt : "none";
    const parsedVector = "parsedFreeTextForVector" in response ? (response.parsedFreeTextForVector ?? "").trim() : "";
    const merged = searchUrl(
      facets,
      ruleset,
      q,
      true,
      parsedTilt,
      parsedVector === q ? "" : parsedVector,
      response.textFacets,
    );
    if (merged.toString() !== sortedParams(url.searchParams)) {
      // Not `url.pathname`: under single-fetch it is `/toolbelt/card-search.data`.
      return redirect(`${ROUTE_PATH}?${merged.toString()}`);
    }
  }

  return {
    facets: facetsToParams(facets).toString(),
    freeTextForVector,
    q,
    results: response.results,
    ruleset,
    textFacets: facetsToParams(response.textFacets, TEXT_PREFIX).toString(),
    tilt,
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

const RULESET_LABEL: Record<Ruleset, string> = {
  expanded: "Expanded",
  glc: "GLC",
  standard: "Standard",
  unlimited: "Unlimited",
};

export default function CardSearchRoute() {
  const {
    facets: facetParams,
    freeTextForVector,
    q,
    results,
    ruleset,
    textFacets: textParams,
    tilt,
    totalMatching,
  } = useLoaderData<typeof loader>();
  const facets = useMemo(() => parseFacetParams(new URLSearchParams(facetParams)), [facetParams]);
  const textFacets = useMemo(() => parseFacetParams(new URLSearchParams(textParams), TEXT_PREFIX), [textParams]);
  // Where the query and a click name the same filter, the query wins — so the
  // click is not shown as active. It stays in the URL and comes back if a later
  // query is silent about that key.
  const shadowed = useMemo(() => new Set(shadowedKeys(facets, textFacets)), [facets, textFacets]);
  const queryChips = useMemo(() => facetChips(textFacets), [textFacets]);
  const clickedChips = useMemo(
    () => facetChips(omitKeys(facets, shadowed)),
    [facets, shadowed],
  );
  const chips = [...queryChips, ...clickedChips];
  const navigation = useNavigation();
  const navigate = useNavigate();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const isSearching = navigation.state === "loading" && navigation.location?.pathname === ROUTE_PATH;
  const hasQuery = q !== "" || chips.length > 0;

  const go = (next: FacetSpec, nextRuleset: Ruleset = ruleset) => {
    setFiltersOpen(false);
    void navigate(toHref(searchUrl(next, nextRuleset, q, true, tilt, freeTextForVector, textFacets)), { replace: true });
  };

  /**
   * The escape hatch from the query. Clearing the words drops the query's facets
   * *and* the ranking they carried, which revoking one filter could not do — the
   * word would still be the strongest ordering signal. Clicked filters survive.
   */
  const clearSearch = () => {
    setFiltersOpen(false);
    void navigate(toHref(searchUrl(facets, ruleset, "", true)), { replace: true });
  };

  const clearAll = () => {
    setFiltersOpen(false);
    void navigate(toHref(searchUrl({}, ruleset, q, true, tilt, freeTextForVector, textFacets)), { replace: true });
  };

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

      <Form className="flex flex-col gap-2 sm:flex-row sm:items-end" method="get" replace>
        {/* Only the clicked filters ride along. The query's own facets are dropped
            so a new search re-reads the new text, and `m`/`t`/`v` are left off
            because all three describe the parse we are about to redo. */}
        {[...facetsToParams(facets).entries()].map(([key, value]) => (
          <input key={key} name={key} type="hidden" value={value} />
        ))}
        <div className="flex min-w-0 flex-1">
          <Input
            className="h-12 rounded-r-none border-r-0 text-lg focus-visible:z-10"
            defaultValue={q}
            disabled={isSearching}
            key={q}
            name="q"
            placeholder='e.g. "what accelerates energy for three colors", "heal a big ex"'
            type="text"
          />
          <Button
            aria-label="Search"
            className="h-12 w-12 shrink-0 rounded-l-none px-0"
            isLoading={isSearching}
            size="lg"
            type="submit"
          >
            {isSearching ? null : <Search className="h-5 w-5" />}
          </Button>
        </div>
        <div className="flex gap-2">
          <Field className="w-36 shrink-0" htmlFor="card-search-ruleset" label="Ruleset">
            <Select
              className="h-12"
              defaultValue={ruleset}
              disabled={isSearching}
              id="card-search-ruleset"
              key={ruleset}
              name="ruleset"
              onChange={(event) => {
                const next = RULESETS.find((f) => f === event.target.value);
                if (next !== undefined && hasQuery) go(facets, next);
              }}
            >
              {RULESETS.map((f) => (
                <option disabled={f !== "standard"} key={f} value={f}>
                  {RULESET_LABEL[f]}
                </option>
              ))}
            </Select>
          </Field>
          <Button
            aria-label={chips.length > 0 ? `Filters, ${chips.length} active` : "Filters"}
            className="h-12 flex-1 gap-2 sm:flex-none"
            onClick={() => setFiltersOpen(true)}
            size="lg"
            type="button"
            variant="outline"
          >
            <SlidersHorizontal className="h-4 w-4" />
            Filters
            {chips.length > 0 ? <Badge variant="brand">{chips.length}</Badge> : null}
          </Button>
        </div>
      </Form>

      {chips.length > 0 ? (
        <div aria-label="Active filters" className="mt-3 flex flex-wrap items-center gap-2" role="list">
          {/* Query chips carry no ×: dropping one would mean dropping the whole
              query, so they are badges and the escape hatch is stated once. */}
          {queryChips.map((chip) => (
            <div key={`q-${chip.label}`} role="listitem">
              <Badge title="From your search text" variant="secondary">
                {chip.label}
              </Badge>
            </div>
          ))}
          {clickedChips.map((chip) => (
            <div key={`c-${chip.label}`} role="listitem">
              <FilterChip label={chip.label} onRemove={() => go(removeFacetChip(facets, chip))} />
            </div>
          ))}
          {q !== "" ? (
            <Button aria-label="Clear search text" onClick={clearSearch} size="sm" type="button" variant="ghost">
              Clear search
            </Button>
          ) : null}
          <Button onClick={clearAll} size="sm" type="button" variant="ghost">
            Clear all
          </Button>
        </div>
      ) : null}

      <FilterDialog
        facets={facets}
        onApply={go}
        onClearSearch={clearSearch}
        onOpenChange={setFiltersOpen}
        open={filtersOpen}
        q={q}
        ruleset={ruleset}
        textFacets={textFacets}
        tilt={tilt}
        vectorText={freeTextForVector}
      />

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
          {hasQuery && results.length > 0 && totalMatching !== undefined ? (
            <ResultCount className="mt-8" shown={results.length} total={totalMatching} />
          ) : null}

          {hasQuery && results.length === 0 ? (
            <EmptyState
              action={
                chips.length > 0 ? (
                  <Button onClick={clearAll} type="button" variant="outline">
                    Clear filters
                  </Button>
                ) : undefined
              }
              className="py-8"
              description={
                chips.length > 0
                  ? "Nothing in the pool matches every filter. Try removing one."
                  : "Try a different phrasing or a more specific function."
              }
              icon={<Search className="h-5 w-5" />}
              title={q !== "" ? `No matches for “${q}”` : "No matches for these filters"}
            />
          ) : null}
          <ul className={results.length > 0 ? "mt-4 space-y-3" : "space-y-3"}>
            {results.map((r) => {
              const primary = r.matchedEntries.find((e) => e.primary) ?? r.matchedEntries[0];
              const secondary = r.matchedEntries.filter((e) => e !== primary);
              return (
                <li className="rounded-xl border border-border/50 bg-surface-raised p-5" key={r.cardId}>
                  <CardFace card={r.card} zoomOnHover />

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

/** The clicked spec minus the keys the query overrode — those are not active. */
function omitKeys(spec: FacetSpec, keys: ReadonlySet<FacetKey>): FacetSpec {
  const out: { -readonly [K in keyof FacetSpec]?: FacetSpec[K] } = { ...spec };
  for (const key of keys) delete out[key];
  return out;
}

function toHref(params: URLSearchParams): string {
  return `${ROUTE_PATH}?${params.toString()}`;
}
