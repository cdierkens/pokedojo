import type { FacetSpec, Format, SearchTilt } from "@pokedojo/logic";

import { CARD_FUNCTION_VERBS } from "@pokedojo/types";
import { Button, Checkbox, Dialog, Label, RangeInput, ToggleChipGroup } from "@pokedojo/ui";
import { Schema } from "effect";
import React, { useEffect, useRef, useState } from "react";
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

const COUNT_DEBOUNCE_MS = 300;
const EMPTY: ReadonlySet<string> = new Set();
const isVerb = Schema.is(Schema.Literal(...CARD_FUNCTION_VERBS));
const isCategory = Schema.is(Schema.Literal("energy", "pokemon", "trainer"));
const isStage = Schema.is(Schema.Literal("basic", "stage1", "stage2"));
const isTrainerType = Schema.is(Schema.Literal("item", "stadium", "supporter", "tool"));

/**
 * Facet editor. Edits a local draft; nothing hits the URL until Apply. The
 * footer count reloads the route loader in count-only mode as the draft changes.
 */
export function FilterDialog({ exclusions, facets, format, onApply, onOpenChange, open, q, textFacets, tilt, vectorText }: FilterDialogProps) {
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
        <Section label="Card type">
          <ToggleChipGroup aria-label="Card type" onChange={setCategory} options={CATEGORY_OPTIONS} value={draft.category ?? EMPTY} />
        </Section>
        <Section label="Trainer type">
          <ToggleChipGroup aria-label="Trainer type" onChange={setTrainerType} options={TRAINER_TYPE_OPTIONS} value={draft.trainerType ?? EMPTY} />
        </Section>
        <Section label="Type">
          <ToggleChipGroup aria-label="Type" onChange={setSet("type")} options={ENERGY_TYPE_OPTIONS} value={draft.type ?? EMPTY} />
        </Section>
        <Section label="Stage">
          <ToggleChipGroup aria-label="Stage" onChange={setStage} options={STAGE_OPTIONS} value={draft.stage ?? EMPTY} />
        </Section>
        <div className="grid gap-6 sm:grid-cols-2">
          <Section label="Mechanic">
            <ToggleChipGroup aria-label="Mechanic" onChange={setSet("mechanic")} options={MECHANIC_OPTIONS} value={draft.mechanic ?? EMPTY} />
          </Section>
          <Section label="Ability">
            <Checkbox
              isSelected={draft.hasAbility === true}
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
        <RangeInput
          label="HP"
          onChange={(range) =>
            setDraft((prev) => {
              const next: Draft = { ...prev };
              if (range.min === undefined && range.max === undefined) delete next.hp;
              else next.hp = range;
              return next;
            })
          }
          value={draft.hp ?? {}}
        />
        <Section label="Weak to">
          <ToggleChipGroup aria-label="Weak to" onChange={setSet("weakness")} options={ENERGY_TYPE_OPTIONS} value={draft.weakness ?? EMPTY} />
        </Section>
        <Section label="Resists">
          <ToggleChipGroup aria-label="Resists" onChange={setSet("resistance")} options={ENERGY_TYPE_OPTIONS} value={draft.resistance ?? EMPTY} />
        </Section>
        <Section label="Function">
          <ToggleChipGroup
            aria-label="Function"
            onChange={toggleFunction}
            options={FUNCTION_OPTIONS}
            value={new Set([...(draft.functions ?? [])].map((s) => s.function))}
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

function Section({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>
      {children}
    </div>
  );
}
