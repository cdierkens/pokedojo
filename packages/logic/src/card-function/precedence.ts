/**
 * Facet precedence — which side of a search wins.
 *
 * A card-search URL carries two independent sets of hard filters:
 *   - `clicked` — facets the user picked in the dialog. They persist across
 *     searches; the user asked for them and nothing else revokes them.
 *   - `text` — facets the parser extracted from the current query. They are a
 *     property of that one query and are re-derived on every search.
 *
 * The text wins. Where the query asserts a facet key, a clicked value for that
 * same key is *retained but inactive* — so a later, silent query lets it come
 * back — rather than unioned in, which would silently widen the user's intent.
 * A range is the sharpest case: clicked `hp 200-300` unioned with a parsed
 * `hp≥60` yields `60-300`, discarding the narrowing the user asked for.
 *
 * OR within a key, AND across keys is unchanged and lives in `matchesFacets`.
 */
import type { FacetSpec, FunctionSelector, NumericRange } from "./types.js";

export type FacetKey = keyof FacetSpec;

export const FACET_KEYS = [
  "attackCostCount",
  "attackEnergy",
  "category",
  "energyType",
  "functions",
  "hasAbility",
  "hp",
  "mechanic",
  "rarity",
  "regulationMark",
  "resistance",
  "retreat",
  "setId",
  "stage",
  "trainerType",
  "type",
  "weakness",
] as const satisfies readonly FacetKey[];

type MutableFacets = { -readonly [K in keyof FacetSpec]?: FacetSpec[K] };

/** The identity of a single set member: a plain value, or `verb` / `verb:target`. */
export function facetMemberText(value: unknown): string {
  if (isSelector(value)) return value.target === undefined ? value.function : `${value.function}:${value.target}`;
  return String(value);
}

/** A stable, comparable rendering of one facet value — for diffing and labels. */
export function facetValueText(value: FacetSpec[FacetKey]): string {
  if (value instanceof Set) return [...value].map(facetMemberText).sort().join("|");
  if (isFacetRange(value)) return `${value.min ?? ""}-${value.max ?? ""}`;
  return facetMemberText(value);
}

/** True when a facet value asserts a filter. An empty set is not an assertion. */
export function isFacetAsserted(value: FacetSpec[FacetKey] | undefined): boolean {
  if (value === undefined) return false;
  if (value instanceof Set) return value.size > 0;
  return true;
}

/** Narrow a facet value to a numeric range — sets and booleans are not ranges. */
export function isFacetRange(value: FacetSpec[FacetKey] | undefined): value is NumericRange {
  return typeof value === "object" && value !== null && !(value instanceof Set);
}

/**
 * The filters a search actually applies: clicked, with the text's assertions
 * laid over the top. An empty set counts as unasserted, so a parse that emitted
 * an empty facet never shadows a real click.
 */
export function resolveFacets(clicked: FacetSpec, text: FacetSpec): FacetSpec {
  const resolved: MutableFacets = {};
  put(resolved, "attackCostCount", pick(clicked, text, "attackCostCount"));
  put(resolved, "attackEnergy", pick(clicked, text, "attackEnergy"));
  put(resolved, "category", pick(clicked, text, "category"));
  put(resolved, "energyType", pick(clicked, text, "energyType"));
  put(resolved, "functions", pick(clicked, text, "functions"));
  put(resolved, "hasAbility", pick(clicked, text, "hasAbility"));
  put(resolved, "hp", pick(clicked, text, "hp"));
  put(resolved, "mechanic", pick(clicked, text, "mechanic"));
  put(resolved, "rarity", pick(clicked, text, "rarity"));
  put(resolved, "regulationMark", pick(clicked, text, "regulationMark"));
  put(resolved, "resistance", pick(clicked, text, "resistance"));
  put(resolved, "retreat", pick(clicked, text, "retreat"));
  put(resolved, "setId", pick(clicked, text, "setId"));
  put(resolved, "stage", pick(clicked, text, "stage"));
  put(resolved, "trainerType", pick(clicked, text, "trainerType"));
  put(resolved, "type", pick(clicked, text, "type"));
  put(resolved, "weakness", pick(clicked, text, "weakness"));
  return resolved;
}

/**
 * Keys where a click and the query disagree — the query wins, so the click is
 * inactive. Agreement is not a conflict: the outcome is what the user wanted
 * either way, and reporting it would be noise.
 */
export function shadowedKeys(clicked: FacetSpec, text: FacetSpec): readonly FacetKey[] {
  return FACET_KEYS.filter(
    (key) =>
      isFacetAsserted(text[key])
      && clicked[key] !== undefined
      && facetValueText(clicked[key]) !== facetValueText(text[key]),
  );
}

function isSelector(value: unknown): value is FunctionSelector {
  return typeof value === "object" && value !== null && "function" in value;
}

function pick<K extends FacetKey>(clicked: FacetSpec, text: FacetSpec, key: K): FacetSpec[K] | undefined {
  const asserted = text[key];
  return isFacetAsserted(asserted) ? asserted : clicked[key];
}

function put<K extends FacetKey>(out: MutableFacets, key: K, value: FacetSpec[K] | undefined): void {
  if (value !== undefined) out[key] = value;
}

