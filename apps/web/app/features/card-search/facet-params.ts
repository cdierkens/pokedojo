/**
 * URL ⇄ FacetSpec codec. The URL is the source of truth for card-search
 * state: `?q=heal&ruleset=standard&type=fire,water&fn=lock:item&hp=120-&m=1`.
 * Unknown values are dropped, never errors — a stale link still searches.
 *
 * Two namespaces, because a search has two independent sets of hard filters:
 * bare keys are what the user clicked, `p`-prefixed keys are what the parser
 * read out of `q`. The query is authoritative per key, so the split is what
 * lets a new search keep the clicks and drop the parse without a second source
 * of truth — and it keeps a shared link self-describing.
 */
import type { FacetSpec, FunctionSelector, NumericRange, Ruleset, SearchTilt } from "@pokedojo/logic";

import { normalizeEnergyType, RULESETS, SEARCH_TILTS } from "@pokedojo/logic";
import { CARD_FUNCTION_VERBS } from "@pokedojo/types";
import { Schema } from "effect";

export interface CardSearchUrlState {
  /** Filters the user clicked. They survive a new query. */
  readonly facets: FacetSpec;
  readonly freeTextForVector: string;
  /** `m=1` — the query's facets are already in the URL; don't re-parse. */
  readonly materialized: boolean;
  readonly q: string;
  readonly ruleset: Ruleset;
  /** Facets the parser read out of `q`. Authoritative per key over `facets`. */
  readonly textFacets: FacetSpec;
  readonly tilt: SearchTilt;
}

/** Namespace prefix for facets that belong to the query rather than to a click. */
export const TEXT_PREFIX = "p";

/** Param holding the query-derived facets the user has explicitly revoked. */
export const EXCLUSION_PARAM = "x";

export function exclusionsToParam(exclusions: ReadonlySet<string>): string {
  return [...exclusions].sort().join(",");
}

export function parseExclusions(params: URLSearchParams): ReadonlySet<string> {
  const ids = (params.get(EXCLUSION_PARAM) ?? "").split(",").map((v) => v.trim()).filter((v) => v !== "");
  return ids.length > 0 ? new Set(ids) : new Set();
}

const isCategory = Schema.is(Schema.Literal("energy", "pokemon", "trainer"));
const isEnergyType = Schema.is(Schema.Literal("basic", "special"));
const isRuleset = Schema.is(Schema.Literal(...RULESETS));
const isStage = Schema.is(Schema.Literal("basic", "stage1", "stage2"));
const isTilt = Schema.is(Schema.Literal(...SEARCH_TILTS));
const isTrainerType = Schema.is(Schema.Literal("item", "stadium", "supporter", "tool"));
const isVerb = Schema.is(Schema.Literal(...CARD_FUNCTION_VERBS));

const RANGE_PATTERN = /^(\d*)-(\d*)$/;

type MutableFacets = { -readonly [K in keyof FacetSpec]?: FacetSpec[K] };

export function facetsToParams(spec: FacetSpec, prefix = ""): URLSearchParams {
  const params = new URLSearchParams();
  const set = (key: string, values: ReadonlySet<string> | undefined) => {
    if (values !== undefined && values.size > 0) params.set(prefix + key, [...values].join(","));
  };
  const range = (key: string, value: NumericRange | undefined) => {
    if (value === undefined || (value.min === undefined && value.max === undefined)) return;
    params.set(prefix + key, `${value.min ?? ""}-${value.max ?? ""}`);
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
  set("reg", spec.regulationMark);
  set("ae", spec.attackEnergy);
  range("hp", spec.hp);
  range("retreat", spec.retreat);
  range("cost", spec.attackCostCount);
  if (spec.hasAbility !== undefined) params.set(prefix + "ability", spec.hasAbility ? "1" : "0");
  if (spec.functions !== undefined && spec.functions.size > 0) {
    params.set(prefix + "fn", [...spec.functions].map((f) => (f.target === undefined ? f.function : `${f.function}:${f.target}`)).join(","));
  }
  return params;
}

export function parseFacetParams(params: URLSearchParams, prefix = ""): FacetSpec {
  const list = (key: string): string[] =>
    (params.get(prefix + key) ?? "").split(",").map((v) => v.trim()).filter((v) => v !== "");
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

  const ability = params.get(prefix + "ability");
  const out: MutableFacets = {};
  assign(out, "attackCostCount", parseRange(params.get(prefix + "cost")));
  assign(out, "attackEnergy", energy("ae"));
  assign(out, "category", guarded("cat", isCategory, lower));
  assign(out, "energyType", guarded("et", isEnergyType, lower));
  assign(out, "functions", parseFunctions(list("fn")));
  if (ability === "1" || ability === "0") out.hasAbility = ability === "1";
  assign(out, "hp", parseRange(params.get(prefix + "hp")));
  assign(out, "mechanic", guarded("mech", isAnyString, lower));
  assign(out, "rarity", plain("rarity"));
  assign(out, "regulationMark", guarded("reg", isAnyString, lower));
  assign(out, "resistance", energy("res"));
  assign(out, "retreat", parseRange(params.get(prefix + "retreat")));
  assign(out, "setId", plain("set"));
  assign(out, "stage", guarded("stage", isStage, lower));
  assign(out, "trainerType", guarded("tt", isTrainerType, lower));
  assign(out, "type", energy("type"));
  assign(out, "weakness", energy("weak"));
  return out;
}

export function parseSearchParams(params: URLSearchParams): CardSearchUrlState {
  const rulesetParam = params.get("ruleset");
  const legacyFormat = params.get("format");
  const rawRuleset = rulesetParam !== null && isRuleset(rulesetParam)
    ? rulesetParam
    : (legacyFormat ?? "standard");
  const rawTilt = params.get("t") ?? "none";
  return {
    facets: parseFacetParams(params),
    freeTextForVector: params.get("v")?.trim() ?? "",
    materialized: params.get("m") === "1",
    q: params.get("q")?.trim() ?? "",
    ruleset: isRuleset(rawRuleset) ? rawRuleset : "standard",
    textFacets: parseFacetParams(params, TEXT_PREFIX),
    tilt: isTilt(rawTilt) ? rawTilt : "none",
  };
}

/** Build a card-search URL. Ruleset is canonical; `format` is only read for old links. */
export function searchUrl(
  facets: FacetSpec,
  ruleset: Ruleset,
  q: string,
  materialized: boolean,
  tilt: SearchTilt = "none",
  vectorText = "",
  textFacets: FacetSpec = {},
): URLSearchParams {
  const params = facetsToParams(facets);
  for (const [key, value] of facetsToParams(textFacets, TEXT_PREFIX)) params.set(key, value);
  if (q !== "") params.set("q", q);
  params.set("ruleset", ruleset);
  if (materialized) {
    params.set("m", "1");
    if (tilt !== "none") params.set("t", tilt);
    if (vectorText !== "") params.set("v", vectorText);
  }
  params.sort();
  return params;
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
