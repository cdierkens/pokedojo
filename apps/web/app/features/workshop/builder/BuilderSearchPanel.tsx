import type { CardBuilderMode, CardFunctionResult, CardFunctionSearchResponse, FacetSpec, SearchTilt } from "@pokedojo/logic";
import type { Decklist } from "@pokedojo/types";

import { Badge, Button, Callout, EmptyState, Input, ResultCount, Skeleton } from "@pokedojo/ui";
import { Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Form } from "react-router";

import { facetChips } from "~/features/card-search/facet-chips";
import { facetsToParams, parseFacetParams, TEXT_PREFIX } from "~/features/card-search/facet-params";

import { BuilderFilterDialog } from "./BuilderFilterDialog";
import { BuilderResultList } from "./BuilderResultList";

export interface BuilderSearchPanelProps {
  readonly draftDecklist: Decklist;
  readonly onAdd: (result: CardFunctionResult) => void;
}

type CardSearchApiResponse =
  | { readonly error: { readonly code: "disabled" | "invalid" | "unavailable"; readonly message: string }; readonly ok: false }
  | {
      readonly mode: CardBuilderMode;
      readonly ok: true;
      readonly parsedFreeTextForVector?: string;
      readonly parsedTilt?: SearchTilt;
      readonly results: readonly CardFunctionResult[];
      readonly textFacetsParams: string;
      readonly totalMatching: number;
    };

interface MaterializedFunctionState {
  readonly q: string;
  readonly textFacets: FacetSpec;
  readonly tilt: SearchTilt;
  readonly vectorText: string;
}

export function BuilderSearchPanel({ draftDecklist, onAdd }: BuilderSearchPanelProps) {
  const [mode, setMode] = useState<CardBuilderMode>("cards");
  const [q, setQ] = useState("");
  const [clickedFacets, setClickedFacets] = useState<FacetSpec>({});
  const [filterOpen, setFilterOpen] = useState(false);
  const [materialized, setMaterialized] = useState<MaterializedFunctionState | null>(null);
  const [submittedQ, setSubmittedQ] = useState("");
  const lastParamsRef = useRef("");
  const appliedParamsRef = useRef("");
  const [isSearching, setIsSearching] = useState(false);
  const [data, setData] = useState<CardSearchApiResponse | undefined>(undefined);

  const load = (path: string) => {
    setIsSearching(true);
    void fetch(path)
      .then(async (response) => {
        if (!response.ok) return null;
        return response.json();
      })
      .then((body: unknown) => {
        setData(
          isCardSearchApiResponse(body)
            ? body
            : { error: { code: "unavailable", message: "Card search is unavailable right now. Try again." }, ok: false },
        );
      })
      .catch(() => {
        setData({
          error: { code: "unavailable", message: "Card search is unavailable right now. Try again." },
          ok: false,
        });
      })
      .finally(() => setIsSearching(false));
  };

  // Fold a settled Function response into local materialized state (retaining
  // tilt/vector across filter-only submits, which omit them in responses).
  useEffect(() => {
    if (
      !isSearching &&
      data?.ok === true &&
      mode === "function" &&
      appliedParamsRef.current !== lastParamsRef.current &&
      lastParamsRef.current !== ""
    ) {
      appliedParamsRef.current = lastParamsRef.current;
      setMaterialized((prev) => ({
        q: submittedQ,
        textFacets: parseFacetParams(new URLSearchParams(data.textFacetsParams), TEXT_PREFIX),
        tilt: data.parsedTilt ?? prev?.tilt ?? "none",
        vectorText: data.parsedFreeTextForVector ?? prev?.vectorText ?? "",
      }));
    }
  }, [data, isSearching, mode, submittedQ]);

  const activeTextFacets: FacetSpec = useMemo(() => {
    if (mode !== "function") return {};
    if (data?.ok === true && submittedQ !== "") {
      return parseFacetParams(new URLSearchParams(data.textFacetsParams), TEXT_PREFIX);
    }
    return materialized?.textFacets ?? {};
  }, [data, materialized, mode, submittedQ]);

  const submit = (nextQ: string, nextMode: CardBuilderMode, nextFacets: FacetSpec, mat: MaterializedFunctionState | null) => {
    const params = facetsToParams(nextFacets);
    if (nextMode === "function" && mat !== null && mat.q === nextQ) {
      for (const [key, value] of facetsToParams(mat.textFacets, TEXT_PREFIX)) params.set(key, value);
      params.set("m", "1");
      if (mat.tilt !== "none") params.set("t", mat.tilt);
      if (mat.vectorText !== "") params.set("v", mat.vectorText);
    }
    params.set("mode", nextMode);
    params.set("limit", "25");
    if (nextQ !== "") params.set("q", nextQ);
    params.sort();
    const path = `/api/card-search?${params.toString()}`;
    lastParamsRef.current = path;
    setSubmittedQ(nextQ);
    load(path);
  };

  const onSubmit = () => {
    submit(q, mode, clickedFacets, materialized);
  };

  const changeQuery = (value: string) => {
    setQ(value);
    if (materialized !== null && value !== materialized.q) setMaterialized(null);
  };

  const clearSearch = () => {
    setQ("");
    setSubmittedQ("");
    setMaterialized(null);
    appliedParamsRef.current = "";
  };

  const retry = () => {
    if (lastParamsRef.current !== "") load(lastParamsRef.current);
  };

  const queryChips = facetChips(activeTextFacets);

  return (
    <div className="space-y-4">
      <div aria-label="Search mode" className="flex flex-wrap gap-2">
        <Button
          onClick={() => setMode("cards")}
          type="button"
          variant={mode === "cards" ? "brand" : "outline"}
        >
          Cards
        </Button>
        <Button
          onClick={() => setMode("function")}
          type="button"
          variant={mode === "function" ? "brand" : "outline"}
        >
          Function
        </Button>
      </div>

      <Form className="flex flex-col gap-2 sm:flex-row sm:items-end" method="get" onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
        <div className="flex min-w-0 flex-1">
          <Input
            aria-label={mode === "cards" ? "Search cards by name, set, or number" : "Search cards by function"}
            className="h-12 rounded-r-none border-r-0 text-lg focus-visible:z-10"
            disabled={isSearching}
            name="q"
            onChange={(event) => changeQuery(event.target.value)}
            placeholder={
              mode === "cards"
                ? 'e.g. "Ultra Ball", "SSP 76", "76"'
                : 'e.g. "what accelerates energy for three colors", "heal a big ex"'
            }
            type="text"
            value={q}
          />
          <Button
            aria-label="Search cards"
            className="h-12 w-12 shrink-0 rounded-l-none px-0"
            isLoading={isSearching}
            size="lg"
            type="submit"
          >
            {isSearching ? null : <Search className="h-5 w-5" />}
          </Button>
        </div>
        <Button
          onClick={() => setFilterOpen(true)}
          type="button"
          variant="outline"
        >
          <SlidersHorizontal className="h-4 w-4" />
          Filters
        </Button>
      </Form>

      {mode === "function" && queryChips.length > 0 ? (
        <div className="space-y-2">
          <Callout
            actions={
              <Button aria-label="Clear search text" onClick={clearSearch} size="sm" type="button" variant="outline">
                Clear search
              </Button>
            }
            title="Your search text is setting these filters"
            variant="info"
          >
            {queryChips.map((chip) => chip.label).join(", ")}. Clear the search to choose your own — the filters you
            pick below are kept.
          </Callout>
          <div aria-label="Filters set by your search text" className="flex flex-wrap gap-2" role="list">
            {queryChips.map((chip) => (
              <Badge key={`${chip.key}-${chip.label}`} title="From your search text" variant="secondary">
                {chip.label}
              </Badge>
            ))}
          </div>
        </div>
      ) : null}

      <BuilderFilterDialog
        facets={clickedFacets}
        onApply={setClickedFacets}
        onClearSearch={clearSearch}
        onOpenChange={setFilterOpen}
        open={filterOpen}
        textFacets={activeTextFacets}
      />

      {isSearching ? (
        <div className="space-y-3" role="status">
          <div className="flex items-center gap-2 text-sm text-content-subtle">
            <span aria-hidden="true">Searching…</span>
          </div>
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : data?.ok === false ? (
        <Callout
          actions={
            <Button onClick={retry} size="sm" type="button" variant="outline">
              Retry
            </Button>
          }
          title="Search unavailable"
          variant="critical"
        >
          {data.error.message}
        </Callout>
      ) : data?.ok === true ? (
        data.results.length === 0 ? (
          <EmptyState
            description="Try a different name, set, number, or fewer filters."
            icon={<Search className="h-5 w-5" />}
            title={submittedQ !== "" ? `No matches for “${submittedQ}”` : "No matches for these filters"}
          />
        ) : (
          <>
            <ResultCount shown={data.results.length} total={data.totalMatching} />
            <BuilderResultList draftDecklist={draftDecklist} onAdd={onAdd} results={data.results} />
          </>
        )
      ) : (
        <p className="text-sm text-content-subtle">
          {mode === "cards"
            ? "Search by card name, set code, or collector number to add an exact printing."
            : "Describe what a card should do, then submit to search by function."}
        </p>
      )}
    </div>
  );
}

function isCardSearchApiResponse(value: unknown): value is CardSearchApiResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    typeof value.ok === "boolean"
  );
}

// Re-exported for route typing parity with the API envelope.
export type { CardFunctionSearchResponse };
