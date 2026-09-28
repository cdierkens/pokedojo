/**
 * Facet exclusions — a filter the query asserted that the user has since
 * revoked.
 *
 * A query-derived chip has to be removable: an LLM that reads "draw" out of
 * "what draws fast" and then hard-filters on it is wrong often enough that the
 * user needs an escape hatch. But the words are *not* edited out of the query —
 * the user typed them, and the text stays exactly as typed.
 *
 * So a removal records `key:value` in `x`, and that facet stops applying. The
 * word stays in the vector text, where it ranks rather than filters, which is
 * the right residual behaviour: drop the `fn=draw` filter and draw cards are
 * still ranked highly, they are just no longer the only candidates.
 */
import type { FacetKey } from "./precedence.js";
import type { FacetSpec } from "./types.js";

import { facetMemberText, facetValueText, isFacetRange } from "./precedence.js";

type MutableFacets = { -readonly [K in keyof FacetSpec]?: FacetSpec[K] };

/** `spec` minus every value the user has revoked. */
export function excludeFacets(spec: FacetSpec, exclusions: ReadonlySet<string>): FacetSpec {
  if (exclusions.size === 0) return spec;
  const out: MutableFacets = {};
  put(out, "attackCostCount", keepScalar("attackCostCount", spec.attackCostCount, exclusions));
  put(out, "attackEnergy", keepSet(spec.attackEnergy, isRevoked("attackEnergy", exclusions)));
  put(out, "category", keepSet(spec.category, isRevoked("category", exclusions)));
  put(out, "energyType", keepSet(spec.energyType, isRevoked("energyType", exclusions)));
  put(out, "functions", keepSet(spec.functions, isRevoked("functions", exclusions)));
  put(out, "hasAbility", keepScalar("hasAbility", spec.hasAbility, exclusions));
  put(out, "hp", keepScalar("hp", spec.hp, exclusions));
  put(out, "mechanic", keepSet(spec.mechanic, isRevoked("mechanic", exclusions)));
  put(out, "rarity", keepSet(spec.rarity, isRevoked("rarity", exclusions)));
  put(out, "resistance", keepSet(spec.resistance, isRevoked("resistance", exclusions)));
  put(out, "retreat", keepScalar("retreat", spec.retreat, exclusions));
  put(out, "setId", keepSet(spec.setId, isRevoked("setId", exclusions)));
  put(out, "stage", keepSet(spec.stage, isRevoked("stage", exclusions)));
  put(out, "trainerType", keepSet(spec.trainerType, isRevoked("trainerType", exclusions)));
  put(out, "type", keepSet(spec.type, isRevoked("type", exclusions)));
  put(out, "weakness", keepSet(spec.weakness, isRevoked("weakness", exclusions)));
  return out;
}

/** The identity of one facet value, as it appears in the `x` param. */
export function facetExclusionId(key: FacetKey, value: string): string {
  return `${key}:${value}`;
}

/**
 * Every exclusion id needed to revoke one facet key outright — the escape hatch
 * the filter dialog offers when the query has already claimed that key.
 */
export function facetExclusionIds(spec: FacetSpec, key: FacetKey): ReadonlySet<string> {
  const facet = spec[key];
  if (facet === undefined) return new Set();
  if (isFacetRange(facet) || typeof facet === "boolean") return new Set([facetExclusionId(key, facetValueText(facet))]);
  const ids = [...facet].map((member) => facetExclusionId(key, facetMemberText(member)));
  return new Set(ids);
}

function isRevoked(key: FacetKey, exclusions: ReadonlySet<string>): (value: unknown) => boolean {
  return (value) => exclusions.has(facetExclusionId(key, facetMemberText(value)));
}

/** Ranges and booleans are single values, so a revocation either applies or it doesn't. */
function keepScalar<K extends FacetKey>(
  key: K,
  value: FacetSpec[K] | undefined,
  exclusions: ReadonlySet<string>,
): FacetSpec[K] | undefined {
  if (value === undefined) return undefined;
  const rendered = isFacetRange(value) || typeof value === "boolean" ? facetValueText(value) : null;
  if (rendered !== null && exclusions.has(facetExclusionId(key, rendered))) return undefined;
  return value;
}

/**
 * Filtering a set must not widen its element type — `Set<string>` is not a
 * `Set<"energy" | "pokemon" | "trainer">` — so the filter is generic in the
 * member and rebuilds a set of the same type.
 */
function keepSet<T>(source: ReadonlySet<T> | undefined, isDropped: (value: T) => boolean): ReadonlySet<T> | undefined {
  if (source === undefined) return undefined;
  const kept = [...source].filter((value) => !isDropped(value));
  return kept.length === 0 ? undefined : new Set(kept);
}

function put<K extends FacetKey>(out: MutableFacets, key: K, value: FacetSpec[K] | undefined): void {
  if (value !== undefined) out[key] = value;
}
