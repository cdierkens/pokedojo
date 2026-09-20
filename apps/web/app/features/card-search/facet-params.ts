/**
 * URL ⇄ FacetSpec codec. The URL is the source of truth for card-search
 * state: `?q=heal&format=standard&type=fire,water&fn=lock:item&hp=120-&m=1`.
 * Unknown values are dropped, never errors — a stale link still searches.
 */
import type { FacetSpec, Format, FunctionSelector, NumericRange, SearchTilt } from "@pokedojo/logic";

import { FORMATS, normalizeEnergyType, SEARCH_TILTS } from "@pokedojo/logic";
import { CARD_FUNCTION_VERBS } from "@pokedojo/types";
import { Schema } from "effect";

export interface CardSearchUrlState {
  readonly facets: FacetSpec;
  readonly format: Format;
  readonly freeTextForVector: string;
  /** `m=1` — parser facets already merged into the URL; don't parse again. */
  readonly materialized: boolean;
  readonly q: string;
  readonly tilt: SearchTilt;
}

const isCategory = Schema.is(Schema.Literal("energy", "pokemon", "trainer"));
const isEnergyType = Schema.is(Schema.Literal("basic", "special"));
const isFormat = Schema.is(Schema.Literal(...FORMATS));
const isStage = Schema.is(Schema.Literal("basic", "stage1", "stage2"));
const isTilt = Schema.is(Schema.Literal(...SEARCH_TILTS));
const isTrainerType = Schema.is(Schema.Literal("item", "stadium", "supporter", "tool"));
const isVerb = Schema.is(Schema.Literal(...CARD_FUNCTION_VERBS));

const RANGE_PATTERN = /^(\d*)-(\d*)$/;

type MutableFacets = { -readonly [K in keyof FacetSpec]?: FacetSpec[K] };

export function facetsToParams(spec: FacetSpec): URLSearchParams {
  const params = new URLSearchParams();
  const set = (key: string, values: ReadonlySet<string> | undefined) => {
    if (values !== undefined && values.size > 0) params.set(key, [...values].join(","));
  };
  const range = (key: string, value: NumericRange | undefined) => {
    if (value === undefined || (value.min === undefined && value.max === undefined)) return;
    params.set(key, `${value.min ?? ""}-${value.max ?? ""}`);
  };

  set("cat", spec.category);
  set("tt", spec.trainerType);
  set("et", spec.energyType);
  set("mech", spec.mechanic);
  set("type", spec.type);
  set("stage", spec.stage);
  set("weak", spec.weakness);
  set("res", spec.resistance);
  set("set", spec.setId);
  set("rarity", spec.rarity);
  set("ae", spec.attackEnergy);
  range("hp", spec.hp);
  range("retreat", spec.retreat);
  range("cost", spec.attackCostCount);
  if (spec.hasAbility !== undefined) params.set("ability", spec.hasAbility ? "1" : "0");
  if (spec.functions !== undefined && spec.functions.size > 0) {
    params.set("fn", [...spec.functions].map((f) => (f.target === undefined ? f.function : `${f.function}:${f.target}`)).join(","));
  }
  return params;
}

export function parseFacetParams(params: URLSearchParams): FacetSpec {
  const list = (key: string): string[] =>
    (params.get(key) ?? "").split(",").map((v) => v.trim()).filter((v) => v !== "");
  const guarded = <T extends string>(key: string, guard: (v: string) => v is T, map: (v: string) => string = (v) => v): ReadonlySet<T> | undefined => {
    const values = list(key).map((v) => map(v)).filter(guard);
    return values.length > 0 ? new Set(values) : undefined;
  };
  const energy = (key: string): ReadonlySet<string> | undefined => {
    const values = list(key).map(normalizeEnergyType).filter((v): v is string => v !== undefined);
    return values.length > 0 ? new Set(values) : undefined;
  };
  const plain = (key: string): ReadonlySet<string> | undefined => {
    const values = list(key);
    return values.length > 0 ? new Set(values) : undefined;
  };
  const lower = (v: string) => v.toLowerCase();

  const ability = params.get("ability");
  const out: MutableFacets = {};
  assign(out, "attackCostCount", parseRange(params.get("cost")));
  assign(out, "attackEnergy", energy("ae"));
  assign(out, "category", guarded("cat", isCategory, lower));
  assign(out, "energyType", guarded("et", isEnergyType, lower));
  assign(out, "functions", parseFunctions(list("fn")));
  if (ability === "1" || ability === "0") out.hasAbility = ability === "1";
  assign(out, "hp", parseRange(params.get("hp")));
  assign(out, "mechanic", guarded("mech", isAnyString, lower));
  assign(out, "rarity", plain("rarity"));
  assign(out, "resistance", energy("res"));
  assign(out, "retreat", parseRange(params.get("retreat")));
  assign(out, "setId", plain("set"));
  assign(out, "stage", guarded("stage", isStage, lower));
  assign(out, "trainerType", guarded("tt", isTrainerType, lower));
  assign(out, "type", energy("type"));
  assign(out, "weakness", energy("weak"));
  return out;
}

export function parseSearchParams(params: URLSearchParams): CardSearchUrlState {
  const rawFormat = params.get("format") ?? "standard";
  const rawTilt = params.get("t") ?? "none";
  return {
    facets: parseFacetParams(params),
    format: isFormat(rawFormat) ? rawFormat : "standard",
    freeTextForVector: params.get("v")?.trim() ?? "",
    materialized: params.get("m") === "1",
    q: params.get("q")?.trim() ?? "",
    tilt: isTilt(rawTilt) ? rawTilt : "none",
  };
}

function assign<K extends keyof FacetSpec>(out: MutableFacets, key: K, value: FacetSpec[K] | undefined): void {
  if (value !== undefined) out[key] = value;
}

function isAnyString(value: string): value is string {
  return value !== "";
}

function parseFunctions(raw: readonly string[]): ReadonlySet<FunctionSelector> | undefined {
  const selectors: FunctionSelector[] = [];
  for (const item of raw) {
    const [verb, target] = item.split(":", 2);
    if (verb === undefined || !isVerb(verb)) continue;
    selectors.push(target !== undefined && target !== "" ? { function: verb, target } : { function: verb });
  }
  return selectors.length > 0 ? new Set(selectors) : undefined;
}

function parseRange(raw: null | string): NumericRange | undefined {
  if (raw === null) return undefined;
  const match = RANGE_PATTERN.exec(raw.trim());
  if (match === null) return undefined;
  const [, lo, hi] = match;
  const range: NumericRange = {
    ...(hi !== undefined && hi !== "" ? { max: Number(hi) } : {}),
    ...(lo !== undefined && lo !== "" ? { min: Number(lo) } : {}),
  };
  return range.min === undefined && range.max === undefined ? undefined : range;
}
