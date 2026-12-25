import type { CardFunctionResult, FacetSpec } from "@pokedojo/logic";
import type { Decklist } from "@pokedojo/types";

import { CARD_NAME_SUGGESTION_MIN_CHARS, normalizeCardSearchText, suggestCardNames } from "@pokedojo/logic";
import { Button, Callout, Combobox, EmptyState, ResultCount, Skeleton } from "@pokedojo/ui";
import { Effect } from "effect";
import { Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Form, Link } from "react-router";

import type { BuilderSearchSnapshot } from "./search-api";

import { BuilderFilterDialog } from "./BuilderFilterDialog";
import { BuilderResultList } from "./BuilderResultList";
import { loadBuilderCardNames } from "./card-names";
import { trackBuilderSearch } from "./search-analytics";
import { BUILDER_SEARCH_ERROR_MESSAGE, requestBuilderSearch } from "./search-api";

export interface BuilderSearchPanelProps {
  readonly draftDecklist: Decklist;
  readonly onAdd: (result: CardFunctionResult) => void;
  readonly onDisabled?: () => void;
}

type NamesState = "error" | "loading" | "ready";

type SearchPhase = "disabled" | "error" | "idle" | "searching";

interface SearchResultsState {
  readonly didYouMean: readonly string[];
  readonly matchKind: "literal" | "near";
  readonly results: readonly CardFunctionResult[];
  readonly totalMatching: number;
}

export function BuilderSearchPanel({ draftDecklist, onAdd, onDisabled }: BuilderSearchPanelProps) {
  const [q, setQ] = useState("");
  const [clickedFacets, setClickedFacets] = useState<FacetSpec>({});
  const [filterOpen, setFilterOpen] = useState(false);
  const [submitted, setSubmitted] = useState<BuilderSearchSnapshot | null>(null);
  const submittedRef = useRef<BuilderSearchSnapshot | null>(null);
  const [resultsState, setResultsState] = useState<null | SearchResultsState>(null);
  const [phase, setPhase] = useState<SearchPhase>("idle");
  const [loadMoreError, setLoadMoreError] = useState<null | string>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [cardNames, setCardNames] = useState<null | readonly string[]>(null);
  const [namesState, setNamesState] = useState<NamesState>("loading");
  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    loadBuilderCardNames()
      .then((names) => {
        if (!active) return;
        setCardNames(names);
        setNamesState("ready");
      })
      .catch(() => {
        if (!active) return;
        setCardNames(null);
        setNamesState("error");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(
    () => () => {
      requestIdRef.current += 1;
      abortRef.current?.abort();
    },
    [],
  );

  const normalizedQuery = normalizeCardSearchText(q);
  const suggestionsActive = normalizedQuery.length >= CARD_NAME_SUGGESTION_MIN_CHARS;
  const suggestionOptions = useMemo(() => {
    if (namesState !== "ready" || cardNames === null || !suggestionsActive) return [];
    return suggestCardNames(cardNames, q).map((name) => ({ id: name, label: name }));
  }, [cardNames, namesState, q, suggestionsActive]);
  const suggestionEmptyMessage =
    suggestionsActive && namesState === "ready"
      ? "No matching card names"
      : suggestionsActive && namesState === "loading"
        ? "Loading card names…"
        : undefined;

  const runSearch = (snapshot: BuilderSearchSnapshot) => {
    const thisRequestId = ++requestIdRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    submittedRef.current = snapshot;
    setSubmitted(snapshot);
    setPhase("searching");
    setResultsState(null);
    setLoadMoreError(null);
    setIsLoadingMore(false);
    const startedAt = Date.now();

    void Effect.runPromise(requestBuilderSearch(snapshot, 0, controller.signal)).then((outcome) => {
      if (requestIdRef.current !== thisRequestId) return;
      const durationMs = Date.now() - startedAt;
      if (outcome._tag === "disabled") {
        setPhase("disabled");
        trackBuilderSearch({ durationMs, match: "none", outcome: "disabled" });
        onDisabled?.();
        return;
      }
      if (outcome._tag === "error") {
        setPhase("error");
        trackBuilderSearch({ durationMs, match: "none", outcome: "error" });
        return;
      }
      const body = outcome.response;
      setResultsState({
        didYouMean: body.didYouMean,
        matchKind: body.matchKind,
        results: body.results,
        totalMatching: body.totalMatching,
      });
      setPhase("idle");
      trackBuilderSearch({
        durationMs,
        match: body.matchKind,
        outcome: body.results.length === 0 ? "empty" : "success",
        totalMatching: body.totalMatching,
      });
    });
  };

  const loadMore = () => {
    const snapshot = submittedRef.current;
    const current = resultsState;
    if (snapshot === null || current === null || current.results.length === 0) return;
    const thisRequestId = ++requestIdRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsLoadingMore(true);

    void Effect.runPromise(
      requestBuilderSearch(snapshot, current.results.length, controller.signal),
    ).then((outcome) => {
      if (requestIdRef.current !== thisRequestId) return;
      if (outcome._tag === "disabled") {
        setIsLoadingMore(false);
        setPhase("disabled");
        onDisabled?.();
        return;
      }
      if (outcome._tag === "error") {
        setIsLoadingMore(false);
        setLoadMoreError(BUILDER_SEARCH_ERROR_MESSAGE);
        return;
      }
      const body = outcome.response;
      setResultsState((previous) =>
        previous === null
          ? null
          : {
              didYouMean: body.didYouMean,
              matchKind: body.matchKind,
              results: [...previous.results, ...body.results],
              totalMatching: body.totalMatching,
            },
      );
      setLoadMoreError(null);
      setIsLoadingMore(false);
    });
  };

  const onSubmit = () => {
    runSearch({ facets: clickedFacets, q });
  };

  const selectName = (name: string) => {
    setQ(name);
    runSearch({ facets: clickedFacets, q: name });
  };

  const retryInitial = () => {
    if (submittedRef.current !== null) runSearch(submittedRef.current);
  };

  if (phase === "disabled") return null;

  const isSearching = phase === "searching";

  return (
    <div className="space-y-4">
      <Form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        method="get"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <Combobox
          aria-label="Search cards by name, set, or number"
          className="min-w-0 flex-1"
          emptyMessage={suggestionEmptyMessage}
          isDisabled={isSearching}
          isLoading={suggestionsActive && namesState === "loading"}
          onInputChange={setQ}
          onSelect={(option) => selectName(option.label)}
          onSubmit={onSubmit}
          options={suggestionOptions}
          placeholder={'e.g. "Ultra Ball", "SSP 76", "76"'}
          value={q}
        />
        <Button
          aria-label="Search cards"
          className="h-10 w-10 shrink-0 rounded-l-none px-0"
          disabled={isSearching}
          isLoading={isSearching}
          type="submit"
        >
          {isSearching ? null : <Search className="h-4 w-4" />}
        </Button>
        <Button
          className="h-10"
          disabled={isSearching}
          onClick={() => setFilterOpen(true)}
          type="button"
          variant="outline"
        >
          <SlidersHorizontal className="h-4 w-4" />
          Filters
        </Button>
      </Form>

      <p className="text-sm text-content-subtle">
        Search by card name, set code, or collector number to add an exact printing.{" "}
        <Link className="text-brand hover:underline" rel="noreferrer" target="_blank" to="/toolbelt/card-search">
          Looking for what a card does? Try Card Search
        </Link>
      </p>

      <BuilderFilterDialog
        facets={clickedFacets}
        onApply={setClickedFacets}
        onOpenChange={setFilterOpen}
        open={filterOpen}
      />

      {isSearching ? (
        <div className="space-y-3" role="status">
          <div className="flex items-center gap-2 text-sm text-content-subtle">
            <span aria-hidden="true">Searching…</span>
          </div>
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : phase === "error" ? (
        <Callout
          actions={
            <Button onClick={retryInitial} size="sm" type="button" variant="outline">
              Retry
            </Button>
          }
          title="Search unavailable"
          variant="critical"
        >
          {BUILDER_SEARCH_ERROR_MESSAGE}
        </Callout>
      ) : resultsState !== null ? (
        resultsState.results.length === 0 ? (
          <EmptyState
            description="Try a different name, set, number, or fewer filters."
            icon={<Search className="h-5 w-5" />}
            title={
              submitted !== null && submitted.q !== ""
                ? `No matches for “${submitted.q}”`
                : "No matches for these filters"
            }
          />
        ) : (
          <>
            {resultsState.matchKind === "near" && submitted !== null ? (
              <Callout title={`No exact matches for “${submitted.q}”`} variant="info">
                <div className="space-y-2">
                  <p>Showing close matches for “{submitted.q}”.</p>
                  {resultsState.didYouMean.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span>Did you mean:</span>
                      {resultsState.didYouMean.map((name) => (
                        <Button
                          key={name}
                          onClick={() => selectName(name)}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          {name}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </Callout>
            ) : null}
            <ResultCount shown={resultsState.results.length} total={resultsState.totalMatching} />
            <BuilderResultList
              draftDecklist={draftDecklist}
              onAdd={onAdd}
              results={resultsState.results}
            />
            {resultsState.results.length < resultsState.totalMatching ? (
              <div className="space-y-3">
                <Button
                  isLoading={isLoadingMore}
                  onClick={loadMore}
                  type="button"
                  variant="outline"
                >
                  Show more
                </Button>
                {loadMoreError !== null ? (
                  <Callout
                    actions={
                      <Button
                        disabled={isLoadingMore}
                        isLoading={isLoadingMore}
                        onClick={loadMore}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        Retry
                      </Button>
                    }
                    title="Could not load more cards"
                    variant="critical"
                  >
                    {loadMoreError}
                  </Callout>
                ) : null}
              </div>
            ) : null}
          </>
        )
      ) : null}
    </div>
  );
}
