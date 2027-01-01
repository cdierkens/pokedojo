export type SlugifyApostrophePolicy = "separate" | "strip";

export interface SlugifyOptions {
  readonly apostrophes?: SlugifyApostrophePolicy;
}

/**
 * Builds a lowercase kebab-case slug.
 *
 * With the default `"separate"` policy, straight and curly apostrophes become
 * separators, preserving stored archetype profile and matchup baseline IDs
 * such as `cynthia-s-garchomp` and `n-s-zoroark`. With `"strip"`, straight and
 * curly apostrophes are removed before slugging, preserving stored glossary
 * term IDs such as `team-rockets-mewtwo-deck` and `bosss-orders`.
 */
export function slugify(value: string, options: SlugifyOptions = {}): string {
  const lowered = value.toLowerCase();
  const withoutApostrophes = options.apostrophes === "strip" ? lowered.replace(/['’]/g, "") : lowered;
  return withoutApostrophes.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
