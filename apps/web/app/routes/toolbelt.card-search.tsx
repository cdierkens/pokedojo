import type { FacetKey, FacetSpec, Format, SearchTilt } from "@pokedojo/logic";
import type { LoaderFunctionArgs } from "react-router";

import { CardFunctionSearch, CardFunctionSearchLive } from "@pokedojo/db";
import { facetExclusionId, facetExclusionIds, facetValueText, FORMATS, hasAnyFacet, shadowedKeys } from "@pokedojo/logic";
import { Badge, Button, CardFace, EmptyState, FilterChip, Input, ResultCount, Select, Skeleton } from "@pokedojo/ui";
import { Effect } from "effect";
import { Loader2, Search, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import { Form, redirect, useLoaderData, useNavigate, useNavigation } from "react-router";

import type { FacetChip } from "~/features/card-search/facet-chips";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { facetChips, removeFacetChip } from "~/features/card-search/facet-chips";
import {
  EXCLUSION_PARAM,
  exclusionsToParam,
  facetsToParams,
  parseFacetParams,
  parseSearchParams,
  TEXT_PREFIX,
} from "~/features/card-search/facet-params";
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
  const { exclusions, facets, format, freeTextForVector, materialized, q, textFacets, tilt } = state;
  // `count=1` is the dialog's live footer count: no redirect, no results.
  const countOnly = url.searchParams.get("count") === "1";

  if (q === "" && !hasAnyFacet(facets) && !hasAnyFacet(textFacets)) {
    return {
      exclusions: exclusionsToParam(exclusions),
      facets: facetsToParams(facets).toString(),
      format,
      freeTextForVector,
      q,
      results: [],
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
      format,
      ...(materialized || countOnly ? { freeTextForVector, tilt } : {}),
      limit: countOnly ? 0 : 25,
      text: q,
      textExclusions: exclusions,
      textFacets,
    });
  });

  // A background count must never take the page to the error boundary.
  const guarded = countOnly
    ? program.pipe(
        Effect.catchTags({
          CardFunctionSearchError: (error) => Effect.logWarning("card-search count failed", error).pipe(Effect.as(NO_COUNT)),
          FormatNotPopulatedError: (error) => Effect.logWarning("card-search count failed", error).pipe(Effect.as(NO_COUNT)),
        }),
      )
    : program;
  const response = await runLoader(guarded.pipe(Effect.provide(CardFunctionSearchLive)), {
    errorMap: { FormatNotPopulatedError: 422 },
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
      format,
      q,
      true,
      parsedTilt,
      parsedVector === q ? "" : parsedVector,
      response.textFacets,
      exclusions,
    );
    if (merged.toString() !== sortedParams(url.searchParams)) {
      // Not `url.pathname`: under single-fetch it is `/toolbelt/card-search.data`.
      return redirect(`${ROUTE_PATH}?${merged.toString()}`);
    }
  }

  return {
    exclusions: exclusionsToParam(exclusions),
    facets: facetsToParams(facets).toString(),
    format,
    freeTextForVector,
    q,
    results: response.results,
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

const FORMAT_LABEL: Record<Format, string> = {
  expanded: "Expanded",
  glc: "GLC",
  standard: "Standard",
};

export default function CardSearchRoute() {
  const {
    exclusions: exclusionParam,
    facets: facetParams,
    format,
    freeTextForVector,
    q,
    results,
    textFacets: textParams,
    tilt,
    totalMatching,
  } = useLoaderData<typeof loader>();
  const facets = useMemo(() => parseFacetParams(new URLSearchParams(facetParams)), [facetParams]);
  const textFacets = useMemo(() => parseFacetParams(new URLSearchParams(textParams), TEXT_PREFIX), [textParams]);
  const exclusions = useMemo(() => new Set(exclusionParam.split(",").filter((id) => id !== "")), [exclusionParam]);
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

  const go = (next: FacetSpec, nextFormat: Format = format) => {
    setFiltersOpen(false);
    void navigate(toHref(searchUrl(next, nextFormat, q, true, tilt, freeTextForVector, textFacets, exclusions)), {
      replace: true,
    });
  };

  /** Revoke one filter the query asserted, without touching the query text. */
  const revoke = (chip: FacetChip) => {
    const value = chipExclusionValue(textFacets, chip);
    if (value === undefined) return;
    const next = new Set(exclusions);
    next.add(facetExclusionId(chip.key, value));
    void navigate(toHref(searchUrl(facets, format, q, true, tilt, freeTextForVector, textFacets, next)), {
      replace: true,
    });
  };

  /** Give a facet key back to the user by revoking whatever the query asserted. */
  const revokeQueryFacet = (key: FacetKey) => {
    const next = new Set(exclusions);
    for (const id of facetExclusionIds(textFacets, key)) next.add(id);
    void navigate(toHref(searchUrl(facets, format, q, true, tilt, freeTextForVector, textFacets, next)), {
      replace: true,
    });
  };

  const clearAll = () => {
    setFiltersOpen(false);
    void navigate(toHref(searchUrl({}, format, q, true, tilt, freeTextForVector, textFacets)), { replace: true });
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

      <Form className="flex flex-col gap-2 sm:flex-row" method="get" replace>
        {/* Only the clicked filters ride along. The query's own facets are dropped
            so a new search re-reads the new text, and `m`/`t`/`v` are left off
            because all three describe the parse we are about to redo. */}
        {[...facetsToParams(facets).entries()].map(([key, value]) => (
          <input key={key} name={key} type="hidden" value={value} />
        ))}
        {exclusions.size > 0 ? <input name={EXCLUSION_PARAM} type="hidden" value={exclusionsToParam(exclusions)} /> : null}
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
          <div className="w-36 shrink-0">
            <Select
              aria-label="Format"
              className="h-12"
              defaultValue={format}
              disabled={isSearching}
              key={format}
              name="format"
              onChange={(event) => {
                const next = FORMATS.find((f) => f === event.target.value);
                if (next !== undefined && hasQuery) go(facets, next);
              }}
            >
              {FORMATS.map((f) => (
                <option disabled={f !== "standard"} key={f} value={f}>
                  {FORMAT_LABEL[f]}
                </option>
              ))}
            </Select>
          </div>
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
          {queryChips.map((chip) => (
            <div key={`q-${chip.label}`} role="listitem">
              <FilterChip
                label={chip.label}
                onRemove={() => revoke(chip)}
                title="From your search text — remove to stop filtering on it"
              />
            </div>
          ))}
          {clickedChips.map((chip) => (
            <div key={`c-${chip.label}`} role="listitem">
              <FilterChip label={chip.label} onRemove={() => go(removeFacetChip(facets, chip))} />
            </div>
          ))}
          <Button onClick={clearAll} size="sm" type="button" variant="ghost">
            Clear all
          </Button>
        </div>
      ) : null}

      <FilterDialog
        exclusions={exclusions}
        facets={facets}
        format={format}
        onApply={go}
        onOpenChange={setFiltersOpen}
        onRevokeQueryFacet={revokeQueryFacet}
        open={filtersOpen}
        q={q}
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

/**
 * The value a chip revokes. A set chip names one member; a range or boolean chip
 * stands for the whole facet. `undefined` when the chip's facet has gone.
 */
function chipExclusionValue(spec: FacetSpec, chip: FacetChip): string | undefined {
  if ("value" in chip) return chip.value;
  const facet = spec[chip.key];
  return facet === undefined ? undefined : facetValueText(facet);
}

/** The clicked spec minus the keys the query overrode — those are not active. */
function omitKeys(spec: FacetSpec, keys: ReadonlySet<FacetKey>): FacetSpec {
  const out: { -readonly [K in keyof FacetSpec]?: FacetSpec[K] } = { ...spec };
  for (const key of keys) delete out[key];
  return out;
}

function searchUrl(
  facets: FacetSpec,
  format: Format,
  q: string,
  materialized: boolean,
  tilt: SearchTilt = "none",
  vectorText = "",
  textFacets: FacetSpec = {},
  exclusions: ReadonlySet<string> = new Set(),
): URLSearchParams {
  const params = facetsToParams(facets);
  for (const [key, value] of facetsToParams(textFacets, TEXT_PREFIX)) params.set(key, value);
  if (q !== "") params.set("q", q);
  params.set("format", format);
  const excluded = exclusionsToParam(exclusions);
  if (excluded !== "") params.set(EXCLUSION_PARAM, excluded);
  if (materialized) {
    params.set("m", "1");
    if (tilt !== "none") params.set("t", tilt);
    if (vectorText !== "") params.set("v", vectorText);
  }
  params.sort();
  return params;
}

function toHref(params: URLSearchParams): string {
  return `${ROUTE_PATH}?${params.toString()}`;
}
