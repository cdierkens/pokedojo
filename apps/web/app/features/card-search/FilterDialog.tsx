import type { FacetKey, FacetSpec, Ruleset, SearchTilt } from "@pokedojo/logic";

import { FACET_KEYS } from "@pokedojo/logic";
import { CARD_FUNCTION_VERBS } from "@pokedojo/types";
import { Button, Callout, Checkbox, Dialog, Label, RangeInput, ToggleChipGroup } from "@pokedojo/ui";
import { Schema } from "effect";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFetcher } from "react-router";

import {
  CATEGORY_OPTIONS,
  countActiveFacets,
  ENERGY_TYPE_OPTIONS,
  facetChips,
  FUNCTION_OPTIONS,
  MECHANIC_OPTIONS,
  STAGE_OPTIONS,
  TRAINER_TYPE_OPTIONS,
} from "./facet-chips";
import { facetsToParams, TEXT_PREFIX } from "./facet-params";

export interface FilterDialogProps {
  facets: FacetSpec;
  onApply: (facets: FacetSpec) => void;
  /** Drop the query text, and with it the filters the query set. */
  onClearSearch: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  q: string;
  ruleset: Ruleset;
  /** Facets the query asserted. The dialog edits clicks only, but the count it
   *  shows has to be computed with the query's filters still applied. */
  textFacets: FacetSpec;
  tilt: SearchTilt;
  vectorText: string;
}
type Draft = { -readonly [K in keyof FacetSpec]?: FacetSpec[K] };

type StringSetKey = "mechanic" | "resistance" | "type" | "weakness";

/** `never` makes it assignable to a `ReadonlySet<T>` for any T. */
const EMPTY: ReadonlySet<never> = new Set();
const COUNT_DEBOUNCE_MS = 300;
const isVerb = Schema.is(Schema.Literal(...CARD_FUNCTION_VERBS));
const isCategory = Schema.is(Schema.Literal("energy", "pokemon", "trainer"));
const isStage = Schema.is(Schema.Literal("basic", "stage1", "stage2"));
const isTrainerType = Schema.is(Schema.Literal("item", "stadium", "supporter", "tool"));

/**
 * Facet editor. Edits a local draft; nothing hits the URL until Apply. The
 * footer count reloads the route loader in count-only mode as the draft changes.
 *
 * A facet key the query has spoken about is not offered for editing — the query
 * is authoritative per key. The reason and the single way out are stated once at
 * the top rather than repeated under every locked section.
 */
export function FilterDialog({ facets, onApply, onClearSearch, onOpenChange, open, q, ruleset, textFacets, tilt, vectorText }: FilterDialogProps) {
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
    ? countParams(draft, ruleset, q, tilt, vectorText, textFacets)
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

  const lockedKeys = useMemo(() => new Set(FACET_KEYS.filter((key) => asserts(textFacets[key]))), [textFacets]);
  const queryChips = useMemo(() => facetChips(textFacets), [textFacets]);
  const locked = (key: FacetKey) => lockedKeys.has(key);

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
        <QueryLockNote lockedKeys={lockedKeys} onClearSearch={onClearSearch} queryChips={queryChips} />

        <Section label="Card type">
          <ToggleChipGroup
            aria-label="Card type"
            isDisabled={locked("category")}
            onChange={setCategory}
            options={CATEGORY_OPTIONS}
            value={mergedSet(draft.category, textFacets.category, locked("category"))}
          />
        </Section>
        <Section label="Trainer type">
          <ToggleChipGroup
            aria-label="Trainer type"
            isDisabled={locked("trainerType")}
            onChange={setTrainerType}
            options={TRAINER_TYPE_OPTIONS}
            value={mergedSet(draft.trainerType, textFacets.trainerType, locked("trainerType"))}
          />
        </Section>
        <Section label="Type">
          <ToggleChipGroup
            aria-label="Type"
            isDisabled={locked("type")}
            onChange={setSet("type")}
            options={ENERGY_TYPE_OPTIONS}
            value={mergedSet(draft.type, textFacets.type, locked("type"))}
          />
        </Section>
        <Section label="Stage">
          <ToggleChipGroup
            aria-label="Stage"
            isDisabled={locked("stage")}
            onChange={setStage}
            options={STAGE_OPTIONS}
            value={mergedSet(draft.stage, textFacets.stage, locked("stage"))}
          />
        </Section>
        <div className="grid gap-6 sm:grid-cols-2">
          <Section label="Mechanic">
            <ToggleChipGroup
              aria-label="Mechanic"
              isDisabled={locked("mechanic")}
              onChange={setSet("mechanic")}
              options={MECHANIC_OPTIONS}
              value={mergedSet(draft.mechanic, textFacets.mechanic, locked("mechanic"))}
            />
          </Section>
          <Section label="Ability">
            <Checkbox
              isDisabled={locked("hasAbility")}
              isSelected={locked("hasAbility") ? textFacets.hasAbility === true : draft.hasAbility === true}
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
        {/* RangeInput carries its own label, so it is not wrapped in a Section. */}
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
        <Section label="Weak to">
          <ToggleChipGroup
            aria-label="Weak to"
            isDisabled={locked("weakness")}
            onChange={setSet("weakness")}
            options={ENERGY_TYPE_OPTIONS}
            value={mergedSet(draft.weakness, textFacets.weakness, locked("weakness"))}
          />
        </Section>
        <Section label="Resists">
          <ToggleChipGroup
            aria-label="Resists"
            isDisabled={locked("resistance")}
            onChange={setSet("resistance")}
            options={ENERGY_TYPE_OPTIONS}
            value={mergedSet(draft.resistance, textFacets.resistance, locked("resistance"))}
          />
        </Section>
        <Section label="Function">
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

/** Does the query assert this key? An empty set is not an assertion. */
function asserts(value: FacetSpec[FacetKey] | undefined): boolean {
  if (value === undefined) return false;
  return !(value instanceof Set) || value.size > 0;
}

function countParams(
  draft: FacetSpec,
  ruleset: Ruleset,
  q: string,
  tilt: SearchTilt,
  vectorText: string,
  textFacets: FacetSpec,
): string {
  const params = facetsToParams(draft);
  for (const [key, value] of facetsToParams(textFacets, TEXT_PREFIX)) params.set(key, value);
  params.set("q", q);
  params.set("ruleset", ruleset);
  params.set("m", "1");
  params.set("count", "1");
  if (tilt !== "none") params.set("t", tilt);
  if (vectorText !== "") params.set("v", vectorText);
  params.sort();
  return params.toString();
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

/**
 * One statement of the rule plus the single way out. Repeating this under each
 * locked section made three copies of one explanation; a greyed-out control
 * with no explanation at all reads as broken, so it is stated once, here.
 */
function QueryLockNote({
  lockedKeys,
  onClearSearch,
  queryChips,
}: {
  lockedKeys: ReadonlySet<FacetKey>;
  onClearSearch: () => void;
  queryChips: readonly { readonly label: string }[];
}) {
  if (lockedKeys.size === 0) return null;
  return (
    <Callout
      actions={
        <Button aria-label="Clear search text" onClick={onClearSearch} size="sm" type="button" variant="outline">
          Clear search
        </Button>
      }
      title="Your search text is setting these filters"
      variant="info"
    >
      {queryChips.map((chip) => chip.label).join(", ")}. Clear the search to choose your own — the filters you
      pick below are kept.
    </Callout>
  );
}

function Section({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>
      {children}
    </div>
  );
}
