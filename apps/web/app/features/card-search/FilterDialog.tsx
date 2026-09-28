import type { FacetKey, FacetSpec, Format, SearchTilt } from "@pokedojo/logic";

import { FACET_KEYS, facetValueText } from "@pokedojo/logic";
import { CARD_FUNCTION_VERBS } from "@pokedojo/types";
import { Button, Checkbox, Dialog, Label, RangeInput, ToggleChipGroup } from "@pokedojo/ui";
import { Schema } from "effect";
import { X } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFetcher } from "react-router";

import {
  CATEGORY_OPTIONS,
  countActiveFacets,
  ENERGY_TYPE_OPTIONS,
  FUNCTION_OPTIONS,
  MECHANIC_OPTIONS,
  STAGE_OPTIONS,
  TRAINER_TYPE_OPTIONS,
} from "./facet-chips";
import { EXCLUSION_PARAM, exclusionsToParam, facetsToParams, TEXT_PREFIX } from "./facet-params";

export interface FilterDialogProps {
  /** Query-derived facets the user has revoked, as `key:value` ids. */
  exclusions: ReadonlySet<string>;
  facets: FacetSpec;
  format: Format;
  onApply: (facets: FacetSpec) => void;
  onOpenChange: (open: boolean) => void;
  /** Hand the facet key back to the user by revoking what the query asserted. */
  onRevokeQueryFacet: (key: FacetKey) => void;
  open: boolean;
  q: string;
  /** Facets the query asserted. The dialog edits clicks only, but the count it
   *  shows has to be computed with the query's filters still applied. */
  textFacets: FacetSpec;
  tilt: SearchTilt;
  vectorText: string;
}
type Draft = { -readonly [K in keyof FacetSpec]?: FacetSpec[K] };

type StringSetKey = "mechanic" | "resistance" | "type" | "weakness";

/** Does the query assert this key? An empty set is not an assertion. */
function asserts(value: FacetSpec[FacetKey] | undefined): boolean {
  if (value === undefined) return false;
  return !(value instanceof Set) || value.size > 0;
}

/** "Water", "Pokémon", "300 or more" — what the locked note tells the user. */
function describeFacet(value: FacetSpec[FacetKey] | undefined): string | undefined {
  return value === undefined ? undefined : facetValueText(value);
}

/** A locked control still shows what it is locked to, so the draft is not a lie. */
function mergedSet<T>(
  draft: ReadonlySet<T> | undefined,
  fromQuery: ReadonlySet<T> | undefined,
  locked: boolean,
): ReadonlySet<T> {
  if (!locked || fromQuery === undefined) return draft ?? EMPTY;
  return new Set<T>([...fromQuery, ...(draft ?? [])]);
}

const COUNT_DEBOUNCE_MS = 300;
/** `never` makes it assignable to a `ReadonlySet<T>` for any T. */
const EMPTY: ReadonlySet<never> = new Set();
const isVerb = Schema.is(Schema.Literal(...CARD_FUNCTION_VERBS));
const isCategory = Schema.is(Schema.Literal("energy", "pokemon", "trainer"));
const isStage = Schema.is(Schema.Literal("basic", "stage1", "stage2"));
const isTrainerType = Schema.is(Schema.Literal("item", "stadium", "supporter", "tool"));

/**
 * Facet editor. Edits a local draft; nothing hits the URL until Apply. The
 * footer count reloads the route loader in count-only mode as the draft changes.
 */
export function FilterDialog({ exclusions, facets, format, onApply, onOpenChange, onRevokeQueryFacet, open, q, textFacets, tilt, vectorText }: FilterDialogProps) {
  const [draft, setDraft] = useState<Draft>(facets);
  const fetcher = useFetcher<{ totalMatching: number | undefined }>();
  const { load } = fetcher;

  // Reset the draft from the URL only when the dialog opens, never mid-edit.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) setDraft(facets);
    wasOpen.current = open;
  }, [facets, open]);

  // The label is only trustworthy when the last loaded count matches the current draft.
  const dispatched = useRef<string | undefined>(undefined);
  const [loaded, setLoaded] = useState<{ key: string; total: number | undefined }>();
  const countKey = open && !(q === "" && countActiveFacets(draft) === 0)
    ? countParams(draft, format, q, tilt, vectorText, textFacets, exclusions)
    : undefined;

  useEffect(() => {
    if (countKey === undefined) return;
    const handle = setTimeout(() => {
      dispatched.current = countKey;
      load(`/toolbelt/card-search?${countKey}`);
    }, COUNT_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [countKey, load]);

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data !== undefined && dispatched.current !== undefined) {
      setLoaded({ key: dispatched.current, total: fetcher.data.totalMatching });
    }
  }, [fetcher.data, fetcher.state]);

  const setSet = (key: StringSetKey) => (value: ReadonlySet<string>) =>
    setDraft((prev) => {
      const next: Draft = { ...prev };
      if (value.size === 0) delete next[key];
      else next[key] = value;
      return next;
    });
  const setCategory = (value: ReadonlySet<string>) =>
    setDraft((prev) => {
      const next: Draft = { ...prev };
      const guarded = new Set([...value].filter(isCategory));
      if (guarded.size === 0) delete next.category;
      else next.category = guarded;
      return next;
    });
  const setStage = (value: ReadonlySet<string>) =>
    setDraft((prev) => {
      const next: Draft = { ...prev };
      const guarded = new Set([...value].filter(isStage));
      if (guarded.size === 0) delete next.stage;
      else next.stage = guarded;
      return next;
    });
  const setTrainerType = (value: ReadonlySet<string>) =>
    setDraft((prev) => {
      const next: Draft = { ...prev };
      const guarded = new Set([...value].filter(isTrainerType));
      if (guarded.size === 0) delete next.trainerType;
      else next.trainerType = guarded;
      return next;
    });

  const toggleFunction = (value: ReadonlySet<string>) =>
    setDraft((prev) => {
      const next: Draft = { ...prev };
      const kept = [...(prev.functions ?? [])].filter((s) => value.has(s.function));
      const known = new Set(kept.map((s) => s.function));
      const added = [...value].filter(isVerb).filter((verb) => !known.has(verb)).map((verb) => ({ function: verb }));
      const selectors = new Set([...kept, ...added]);
      if (selectors.size === 0) delete next.functions;
      else next.functions = selectors;
      return next;
    });

  // The query is authoritative per key, so a key it has spoken about is not
  // offered for editing. It stays visible, greyed, with the reason and a way out.
  const lockedKeys = useMemo(() => new Set(FACET_KEYS.filter((key) => asserts(textFacets[key]))), [textFacets]);
  const locked = (key: FacetKey) => lockedKeys.has(key);

  const idle = countKey === undefined;
  const settled = loaded !== undefined && loaded.key === countKey;
  const counting = !idle && !settled;
  const total = settled ? loaded.total : undefined;
  const applyLabel = idle || (settled && total === undefined)
    ? "Apply"
    : counting
      ? "Counting…"
      : `See ${total} ${total === 1 ? "card" : "cards"}`;

  return (
    <Dialog
      description="Combine filters with your search text. Values within a group are OR; groups are AND."
      footer={
        <>
          <Button onClick={() => setDraft({})} type="button" variant="ghost">
            Clear all
          </Button>
          <Button onClick={() => onOpenChange(false)} type="button" variant="outline">
            Cancel
          </Button>
          <Button isLoading={counting} onClick={() => onApply(draft)} type="button">
            {applyLabel}
          </Button>
        </>
      }
      onOpenChange={onOpenChange}
      open={open}
      size="lg"
      title="Filters"
    >
      <div className="space-y-6">
        <Section
          label="Card type"
          locked={locked("category")}
          onUnlock={() => onRevokeQueryFacet("category")}
          queryLabel={describeFacet(textFacets.category)}
        >
          <ToggleChipGroup
            aria-label="Card type"
            isDisabled={locked("category")}
            onChange={setCategory}
            options={CATEGORY_OPTIONS}
            value={mergedSet(draft.category, textFacets.category, locked("category"))}
          />
        </Section>
        <Section
          label="Trainer type"
          locked={locked("trainerType")}
          onUnlock={() => onRevokeQueryFacet("trainerType")}
          queryLabel={describeFacet(textFacets.trainerType)}
        >
          <ToggleChipGroup
            aria-label="Trainer type"
            isDisabled={locked("trainerType")}
            onChange={setTrainerType}
            options={TRAINER_TYPE_OPTIONS}
            value={mergedSet(draft.trainerType, textFacets.trainerType, locked("trainerType"))}
          />
        </Section>
        <Section
          label="Type"
          locked={locked("type")}
          onUnlock={() => onRevokeQueryFacet("type")}
          queryLabel={describeFacet(textFacets.type)}
        >
          <ToggleChipGroup
            aria-label="Type"
            isDisabled={locked("type")}
            onChange={setSet("type")}
            options={ENERGY_TYPE_OPTIONS}
            value={mergedSet(draft.type, textFacets.type, locked("type"))}
          />
        </Section>
        <Section
          label="Stage"
          locked={locked("stage")}
          onUnlock={() => onRevokeQueryFacet("stage")}
          queryLabel={describeFacet(textFacets.stage)}
        >
          <ToggleChipGroup
            aria-label="Stage"
            isDisabled={locked("stage")}
            onChange={setStage}
            options={STAGE_OPTIONS}
            value={mergedSet(draft.stage, textFacets.stage, locked("stage"))}
          />
        </Section>
        <div className="grid gap-6 sm:grid-cols-2">
          <Section
            label="Mechanic"
            locked={locked("mechanic")}
            onUnlock={() => onRevokeQueryFacet("mechanic")}
            queryLabel={describeFacet(textFacets.mechanic)}
          >
            <ToggleChipGroup
              aria-label="Mechanic"
              isDisabled={locked("mechanic")}
              onChange={setSet("mechanic")}
              options={MECHANIC_OPTIONS}
              value={mergedSet(draft.mechanic, textFacets.mechanic, locked("mechanic"))}
            />
          </Section>
          <Section
            label="Ability"
            locked={locked("hasAbility")}
            onUnlock={() => onRevokeQueryFacet("hasAbility")}
            queryLabel={describeFacet(textFacets.hasAbility)}
          >
            <Checkbox
              isDisabled={locked("hasAbility")}
              isSelected={draft.hasAbility === true || (locked("hasAbility") && textFacets.hasAbility === true)}
              onChange={(selected) =>
                setDraft((prev) => {
                  const next: Draft = { ...prev };
                  if (selected) next.hasAbility = true;
                  else delete next.hasAbility;
                  return next;
                })
              }
            >
              Has an Ability
            </Checkbox>
          </Section>
        </div>
        {/* RangeInput carries its own label, so the lock note sits beside it
            rather than inside a Section that would label it twice. */}
        <div className="flex flex-col gap-2">
          <RangeInput
            isDisabled={locked("hp")}
            label="HP"
            onChange={(range) =>
            setDraft((prev) => {
              const next: Draft = { ...prev };
              if (range.min === undefined && range.max === undefined) delete next.hp;
              else next.hp = range;
              return next;
            })
          }
            value={locked("hp") && textFacets.hp !== undefined ? textFacets.hp : draft.hp ?? {}}
          />
          <QueryLockNote
            label="HP"
            locked={locked("hp")}
            onUnlock={() => onRevokeQueryFacet("hp")}
            queryLabel={describeFacet(textFacets.hp)}
          />
        </div>
        <Section
          label="Weak to"
          locked={locked("weakness")}
          onUnlock={() => onRevokeQueryFacet("weakness")}
          queryLabel={describeFacet(textFacets.weakness)}
        >
          <ToggleChipGroup
            aria-label="Weak to"
            isDisabled={locked("weakness")}
            onChange={setSet("weakness")}
            options={ENERGY_TYPE_OPTIONS}
            value={mergedSet(draft.weakness, textFacets.weakness, locked("weakness"))}
          />
        </Section>
        <Section
          label="Resists"
          locked={locked("resistance")}
          onUnlock={() => onRevokeQueryFacet("resistance")}
          queryLabel={describeFacet(textFacets.resistance)}
        >
          <ToggleChipGroup
            aria-label="Resists"
            isDisabled={locked("resistance")}
            onChange={setSet("resistance")}
            options={ENERGY_TYPE_OPTIONS}
            value={mergedSet(draft.resistance, textFacets.resistance, locked("resistance"))}
          />
        </Section>
        <Section
          label="Function"
          locked={locked("functions")}
          onUnlock={() => onRevokeQueryFacet("functions")}
          queryLabel={describeFacet(textFacets.functions)}
        >
          <ToggleChipGroup
            aria-label="Function"
            isDisabled={locked("functions")}
            onChange={toggleFunction}
            options={FUNCTION_OPTIONS}
            value={new Set([...(locked("functions") ? textFacets.functions ?? [] : draft.functions ?? [])].map((s) => s.function))}
          />
        </Section>
      </div>
    </Dialog>
  );
}

function countParams(
  draft: FacetSpec,
  format: Format,
  q: string,
  tilt: SearchTilt,
  vectorText: string,
  textFacets: FacetSpec,
  exclusions: ReadonlySet<string>,
): string {
  const params = facetsToParams(draft);
  for (const [key, value] of facetsToParams(textFacets, TEXT_PREFIX)) params.set(key, value);
  params.set("q", q);
  params.set("format", format);
  params.set("m", "1");
  params.set("count", "1");
  const excluded = exclusionsToParam(exclusions);
  if (excluded !== "") params.set(EXCLUSION_PARAM, excluded);
  if (tilt !== "none") params.set("t", tilt);
  if (vectorText !== "") params.set("v", vectorText);
  params.sort();
  return params.toString();
}

/**
 * Why a control is greyed out, and the one click that undoes it. A disabled
 * control with no explanation reads as broken, so the reason and the escape
 * hatch are part of the locked state rather than an addition to it.
 */
function QueryLockNote({
  label,
  locked,
  onUnlock,
  queryLabel,
}: {
  label: string;
  locked: boolean;
  onUnlock: () => void;
  queryLabel: string | undefined;
}) {
  if (!locked || queryLabel === undefined) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-content-subtle">
      <span>
        Your search text says <span className="font-semibold text-content-primary">{queryLabel}</span>.
      </span>
      <Button
        aria-label={`Stop filtering on ${label.toLowerCase()} from your search text`}
        className="h-6 px-2 text-xs"
        onClick={onUnlock}
        type="button"
        variant="ghost"
      >
        <X className="h-3 w-3" />
        Stop filtering
      </Button>
    </p>
  );
}

/**
 * One facet group. When `locked`, the control is disabled and an inline note
 * says why — a greyed-out control with no explanation reads as broken, so the
 * reason and the escape hatch are part of the locked state, not an extra.
 */
function Section({
  children,
  label,
  locked,
  onUnlock,
  queryLabel,
}: {
  children: React.ReactNode;
  label: string;
  locked: boolean;
  onUnlock: () => void;
  queryLabel: string | undefined;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>
      {children}
      <QueryLockNote label={label} locked={locked} onUnlock={onUnlock} queryLabel={queryLabel} />
    </div>
  );
}
