import type { FacetKey, FacetSpec } from "@pokedojo/logic";

import { FACET_KEYS, isFacetAsserted } from "@pokedojo/logic";
import { SET_CATALOG } from "@pokedojo/logic";
import { CARD_FUNCTION_VERBS } from "@pokedojo/types";
import { Button, Callout, Checkbox, Dialog, Field, Input, Label, RangeInput, ToggleChipGroup } from "@pokedojo/ui";
import { Schema } from "effect";
import { useEffect, useState } from "react";

import {
  CATEGORY_OPTIONS,
  countActiveFacets,
  ENERGY_TYPE_OPTIONS,
  FUNCTION_OPTIONS,
  MECHANIC_OPTIONS,
  STAGE_OPTIONS,
  TRAINER_TYPE_OPTIONS,
} from "~/features/card-search/facet-chips";

export interface BuilderFilterDialogProps {
  readonly facets: FacetSpec;
  readonly onApply: (facets: FacetSpec) => void;
  readonly onClearSearch: () => void;
  readonly onOpenChange: (open: boolean) => void;
  readonly open: boolean;
  readonly textFacets: FacetSpec;
}

type Draft = { -readonly [K in keyof FacetSpec]?: FacetSpec[K] };
type SetKey = "category" | "mechanic" | "regulationMark" | "resistance" | "setId" | "stage" | "trainerType" | "type" | "weakness";

const EMPTY: ReadonlySet<never> = new Set();
const isVerb = Schema.is(Schema.Literal(...CARD_FUNCTION_VERBS));

const REGULATION_OPTIONS = [
  { label: "H", value: "h" },
  { label: "I", value: "i" },
  { label: "J", value: "j" },
  { label: "No mark", value: "none" },
] as const;

const SET_OPTIONS = [...new Map(SET_CATALOG.map((entry) => [entry.tcgdexId, entry] as const)).values()].map(
  (entry) => ({ label: `${entry.name} (${entry.liveCode})`, value: entry.tcgdexId }),
);

export function BuilderFilterDialog({
  facets,
  onApply,
  onClearSearch,
  onOpenChange,
  open,
  textFacets,
}: BuilderFilterDialogProps) {
  const [draft, setDraft] = useState<Draft>(facets);
  const [rarityText, setRarityText] = useState("");

  useEffect(() => {
    if (open) {
      setDraft(facets);
      setRarityText([...(facets.rarity ?? [])].join(", "));
    }
  }, [facets, open]);

  const lockedKeys = new Set(FACET_KEYS.filter((key) => isFacetAsserted(textFacets[key])));
  const locked = (key: FacetKey) => lockedKeys.has(key);
  const lockedSet = (key: SetKey) => mergedSet(draft[key], textFacets[key], locked(key));

  const setSet =
    (key: "mechanic" | "regulationMark" | "resistance" | "setId" | "type" | "weakness") =>
    (value: ReadonlySet<string>) =>
      setDraft((prev) => {
        const next = { ...prev };
        if (value.size === 0) delete next[key];
        else next[key] = value;
        return next;
      });

  const setCategory = (value: ReadonlySet<string>) =>
    setDraft((prev) => {
      const next = { ...prev };
      const guarded = new Set([...value].filter((v) => v === "energy" || v === "pokemon" || v === "trainer"));
      if (guarded.size === 0) delete next.category;
      else next.category = guarded;
      return next;
    });

  const setStage = (value: ReadonlySet<string>) =>
    setDraft((prev) => {
      const next = { ...prev };
      const guarded = new Set([...value].filter((v) => v === "basic" || v === "stage1" || v === "stage2"));
      if (guarded.size === 0) delete next.stage;
      else next.stage = guarded;
      return next;
    });

  const setTrainerType = (value: ReadonlySet<string>) =>
    setDraft((prev) => {
      const next = { ...prev };
      const guarded = new Set(
        [...value].filter((v) => v === "item" || v === "stadium" || v === "supporter" || v === "tool"),
      );
      if (guarded.size === 0) delete next.trainerType;
      else next.trainerType = guarded;
      return next;
    });

  const toggleFunction = (value: ReadonlySet<string>) =>
    setDraft((prev) => {
      const next = { ...prev };
      const kept = [...(prev.functions ?? [])].filter((selector) => value.has(selector.function));
      const known = new Set(kept.map((selector) => selector.function));
      const added = [...value]
        .filter(isVerb)
        .filter((verb) => !known.has(verb))
        .map((verb) => ({ function: verb }));
      const selectors = new Set([...kept, ...added]);
      if (selectors.size === 0) delete next.functions;
      else next.functions = selectors;
      return next;
    });

  const apply = () => {
    const rarity = new Set(
      rarityText
        .split(",")
        .map((value) => value.trim())
        .filter((value) => value !== ""),
    );
    const next: Draft = { ...draft };
    if (rarity.size === 0) delete next.rarity;
    else next.rarity = rarity;
    onApply(next);
    onOpenChange(false);
  };

  const clearAll = () => {
    setDraft({});
    setRarityText("");
  };

  return (
    <Dialog
      description="Combine filters with your search. Values within a group are OR; groups are AND."
      footer={
        <>
          <Button onClick={clearAll} type="button" variant="ghost">
            Clear all
          </Button>
          <Button onClick={() => onOpenChange(false)} type="button" variant="outline">
            Cancel
          </Button>
          <Button onClick={apply} type="button">
            Apply filters{countActiveFacets(draft) > 0 ? ` (${countActiveFacets(draft)})` : ""}
          </Button>
        </>
      }
      onOpenChange={onOpenChange}
      open={open}
      size="lg"
      title="Filters"
    >
      <div className="space-y-6">
        {lockedKeys.size > 0 ? (
          <Callout
            actions={
              <Button aria-label="Clear search text" onClick={onClearSearch} size="sm" type="button" variant="outline">
                Clear search
              </Button>
            }
            title="Your search text is setting these filters"
            variant="info"
          >
            Clear the search to choose your own — the filters you pick below are kept.
          </Callout>
        ) : null}

        <Section label="Card type">
          <ToggleChipGroup
            aria-label="Card type"
            isDisabled={locked("category")}
            onChange={setCategory}
            options={CATEGORY_OPTIONS}
            value={lockedSet("category")}
          />
        </Section>
        <Section label="Trainer type">
          <ToggleChipGroup
            aria-label="Trainer type"
            isDisabled={locked("trainerType")}
            onChange={setTrainerType}
            options={TRAINER_TYPE_OPTIONS}
            value={lockedSet("trainerType")}
          />
        </Section>
        <Section label="Type">
          <ToggleChipGroup
            aria-label="Type"
            isDisabled={locked("type")}
            onChange={setSet("type")}
            options={ENERGY_TYPE_OPTIONS}
            value={lockedSet("type")}
          />
        </Section>
        <Section label="Stage">
          <ToggleChipGroup
            aria-label="Stage"
            isDisabled={locked("stage")}
            onChange={setStage}
            options={STAGE_OPTIONS}
            value={lockedSet("stage")}
          />
        </Section>
        <Section label="Mechanic">
          <ToggleChipGroup
            aria-label="Mechanic"
            isDisabled={locked("mechanic")}
            onChange={setSet("mechanic")}
            options={MECHANIC_OPTIONS}
            value={lockedSet("mechanic")}
          />
        </Section>
        <Section label="Regulation mark">
          <ToggleChipGroup
            aria-label="Regulation mark"
            isDisabled={locked("regulationMark")}
            onChange={setSet("regulationMark")}
            options={REGULATION_OPTIONS}
            value={lockedSet("regulationMark")}
          />
        </Section>
        <Section label="Set">
          <ToggleChipGroup
            aria-label="Set"
            isDisabled={locked("setId")}
            onChange={setSet("setId")}
            options={SET_OPTIONS}
            value={lockedSet("setId")}
          />
        </Section>
        <Field
          description="Exact rarity names, comma-separated (for example Double Rare, Uncommon)."
          htmlFor="builder-rarity"
          label="Rarity"
        >
          <Input
            disabled={locked("rarity")}
            id="builder-rarity"
            onChange={(event) => setRarityText(event.target.value)}
            placeholder="Double Rare, Uncommon"
            value={locked("rarity") ? [...(textFacets.rarity ?? [])].join(", ") : rarityText}
          />
        </Field>
        <Section label="Ability">
          <Checkbox
            isDisabled={locked("hasAbility")}
            isSelected={locked("hasAbility") ? textFacets.hasAbility === true : draft.hasAbility === true}
            onChange={(selected) =>
              setDraft((prev) => {
                const next = { ...prev };
                if (selected) next.hasAbility = true;
                else delete next.hasAbility;
                return next;
              })
            }
          >
            Has an Ability
          </Checkbox>
        </Section>
        <RangeInput
          isDisabled={locked("hp")}
          label="HP"
          onChange={(range) =>
            setDraft((prev) => {
              const next = { ...prev };
              if (range.min === undefined && range.max === undefined) delete next.hp;
              else next.hp = range;
              return next;
            })
          }
          value={locked("hp") && textFacets.hp !== undefined ? textFacets.hp : draft.hp ?? {}}
        />
        <RangeInput
          isDisabled={locked("retreat")}
          label="Retreat cost"
          onChange={(range) =>
            setDraft((prev) => {
              const next = { ...prev };
              if (range.min === undefined && range.max === undefined) delete next.retreat;
              else next.retreat = range;
              return next;
            })
          }
          value={locked("retreat") && textFacets.retreat !== undefined ? textFacets.retreat : draft.retreat ?? {}}
        />
        <RangeInput
          isDisabled={locked("attackCostCount")}
          label="Attack cost count"
          onChange={(range) =>
            setDraft((prev) => {
              const next = { ...prev };
              if (range.min === undefined && range.max === undefined) delete next.attackCostCount;
              else next.attackCostCount = range;
              return next;
            })
          }
          value={locked("attackCostCount") && textFacets.attackCostCount !== undefined ? textFacets.attackCostCount : draft.attackCostCount ?? {}}
        />
        <Section label="Weak to">
          <ToggleChipGroup
            aria-label="Weak to"
            isDisabled={locked("weakness")}
            onChange={setSet("weakness")}
            options={ENERGY_TYPE_OPTIONS}
            value={lockedSet("weakness")}
          />
        </Section>
        <Section label="Resists">
          <ToggleChipGroup
            aria-label="Resists"
            isDisabled={locked("resistance")}
            onChange={setSet("resistance")}
            options={ENERGY_TYPE_OPTIONS}
            value={lockedSet("resistance")}
          />
        </Section>
        <Section label="Function">
          <ToggleChipGroup
            aria-label="Function"
            isDisabled={locked("functions")}
            onChange={toggleFunction}
            options={FUNCTION_OPTIONS}
            value={new Set([...(locked("functions") ? textFacets.functions ?? [] : draft.functions ?? [])].map((selector) => selector.function))}
          />
        </Section>
      </div>
    </Dialog>
  );
}

function mergedSet<T>(
  draft: ReadonlySet<T> | undefined,
  fromQuery: ReadonlySet<T> | undefined,
  locked: boolean,
): ReadonlySet<T> {
  if (!locked || fromQuery === undefined) return draft ?? EMPTY;
  return new Set<T>([...fromQuery, ...(draft ?? [])]);
}

function Section({ children, label }: { readonly children: React.ReactNode; readonly label: string }) {
  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>
      {children}
    </div>
  );
}
