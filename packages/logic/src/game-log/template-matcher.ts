/**
 * Template Matcher
 *
 * Compiles PTCG Live battle-log templates (e.g. `[playerName] played
 * [cardName] to the Bench.`) into anchored named-capture regexes, then
 * matches lines against the whole set in specificity order.
 *
 * A "template" is any string with `[placeholderName]` slots. The set
 * that ships with this module is the `blog_loc_*` bundle for each
 * supported locale, observed in PTCG Live's public localization cache —
 * the strings any user sees when they click the in-app "Copy Log"
 * button. All locales share the same 227 template keys; only the string
 * values differ. The bundles are re-extractable from the game's
 * `localization-cache/{datedSnapshot}/{locale}` tables.
 *
 * Specificity: sort by the number of *literal* (non-placeholder)
 * characters, descending. That way `[X] is now in the Active Spot.`
 * (many literal chars, one placeholder) beats `[X] is now [Y].` (fewer
 * literal chars, two placeholders) when both would match a line.
 */

import { Schema as S } from "effect";

import blogTemplatesDeJson from "./templates/blog-templates.de.json" with {
  type: "json",
};
import blogTemplatesEnJson from "./templates/blog-templates.en.json" with {
  type: "json",
};
import blogTemplatesEsJson from "./templates/blog-templates.es.json" with {
  type: "json",
};
import blogTemplatesEsLaJson from "./templates/blog-templates.es_la.json" with {
  type: "json",
};
import blogTemplatesFrJson from "./templates/blog-templates.fr.json" with {
  type: "json",
};
import blogTemplatesItJson from "./templates/blog-templates.it.json" with {
  type: "json",
};
import blogTemplatesPtbrJson from "./templates/blog-templates.ptbr.json" with {
  type: "json",
};

const TemplateEntrySchema = S.Struct({
  placeholders: S.Array(S.String),
  template: S.String,
});

const TemplateBundleSchema = S.Record({
  key: S.String,
  value: TemplateEntrySchema,
});

export type TemplateBundle = S.Schema.Type<typeof TemplateBundleSchema>;
export type TemplateEntry = S.Schema.Type<typeof TemplateEntrySchema>;

export interface TemplateMatch {
  readonly groups: Readonly<Record<string, string>>;
  readonly template: string;
  readonly templateKey: string;
}

export interface TemplateMatcher {
  match(line: string): null | TemplateMatch;
  readonly size: number;
}

const PLACEHOLDER_SPLIT_RE = /(\[[a-zA-Z][a-zA-Z0-9_]*\])/;
const PLACEHOLDER_TEST_RE = /^\[([a-zA-Z][a-zA-Z0-9_]*)\]$/;
const REGEX_META_RE = /[.*+?^${}()|[\]\\]/g;

interface CompiledEntry {
  readonly key: string;
  readonly literalLen: number;
  readonly regex: RegExp;
  readonly template: string;
}

/**
 * Compile one template string into an anchored regex with named capture
 * groups. Repeated placeholders (`[foo] ... [foo]`) become
 * backreferences so both slots must match the same value.
 */
export function compileTemplate(template: string): RegExp {
  const parts = template.split(PLACEHOLDER_SPLIT_RE);
  const seen = new Set<string>();
  const pattern = parts
    .map((part) => {
      const match = PLACEHOLDER_TEST_RE.exec(part);
      if (match !== null) {
        const name = match[1];
        if (seen.has(name)) return `\\k<${name}>`;
        seen.add(name);
        return `(?<${name}>.+?)`;
      }
      return escapeLiteral(part);
    })
    .join("");
  return new RegExp(`^${pattern}$`);
}

export function createTemplateMatcher(bundle: TemplateBundle): TemplateMatcher {
  const compiled = compileBundle(bundle);
  return {
    match(line: string): null | TemplateMatch {
      for (const entry of compiled) {
        const result = entry.regex.exec(line);
        if (result === null) continue;
        return {
          groups: { ...(result.groups ?? {}) },
          template: entry.template,
          templateKey: entry.key,
        };
      }
      return null;
    },
    size: compiled.length,
  };
}

function compileBundle(bundle: TemplateBundle): CompiledEntry[] {
  return Object.entries(bundle)
    .map(([key, entry]) => {
      const placeholderChars = entry.placeholders.reduce(
        (sum, name) => sum + name.length + 2,
        0,
      );
      const literalLen = entry.template.length - placeholderChars;
      return {
        key,
        literalLen,
        regex: compileTemplate(entry.template),
        template: entry.template,
      };
    })
    .sort((a, b) => b.literalLen - a.literalLen);
}

function escapeLiteral(text: string): string {
  return text.replace(REGEX_META_RE, "\\$&");
}

/**
 * The English `blog_loc_*` template bundle extracted from PTCG Live's
 * public localization cache. Decoded through Effect Schema at module
 * load so structural drift in the JSON file fails loudly at import.
 */
export const englishBlogTemplates: TemplateBundle = S.decodeUnknownSync(
  TemplateBundleSchema,
  { onExcessProperty: "ignore" },
)(blogTemplatesEnJson);

/** Default matcher backed by the shipped English template bundle. */
export const defaultTemplateMatcher: TemplateMatcher =
  createTemplateMatcher(englishBlogTemplates);

// --- Locale support ---

/** Locale codes PTCG Live ships battle-log bundles for. */
export type BlogLocale = "de" | "en" | "es" | "es_la" | "fr" | "it" | "ptbr";

export const ALL_BLOG_LOCALES: readonly BlogLocale[] = [
  "en",
  "de",
  "es",
  "es_la",
  "fr",
  "it",
  "ptbr",
] as const;

const BLOG_LOCALE_BUNDLES: Record<BlogLocale, unknown> = {
  de: blogTemplatesDeJson,
  en: blogTemplatesEnJson,
  es: blogTemplatesEsJson,
  es_la: blogTemplatesEsLaJson,
  fr: blogTemplatesFrJson,
  it: blogTemplatesItJson,
  ptbr: blogTemplatesPtbrJson,
};

const decodeBundle = (raw: unknown): TemplateBundle =>
  S.decodeUnknownSync(TemplateBundleSchema, { onExcessProperty: "ignore" })(raw);

/**
 * Every locale's `blog_loc_*` template bundle. All locales share the
 * same key set — only the string values differ.
 */
export const blogTemplateBundles: Readonly<Record<BlogLocale, TemplateBundle>> =
  buildTemplateBundleRecord();

/** Precompiled matcher per locale. */
export const blogTemplateMatchers: Readonly<Record<BlogLocale, TemplateMatcher>> =
  buildTemplateMatcherRecord(blogTemplateBundles);

/**
 * Detect which locale a battle-log export is in by scoring each locale's
 * template matcher against the log's non-blank lines. The locale whose
 * templates match the most lines wins. Blank lines are ignored.
 *
 * Locales that share headers (`es` vs `es_la` both start with
 * `Preparación`) are disambiguated by the body lines, where the
 * templates diverge. Unrecognisable logs default to `"en"`.
 */
export function detectBattleLogLanguage(log: string): BlogLocale {
  const lines = log
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) return "en";

  let best: BlogLocale = "en";
  let bestScore = -1;
  for (const locale of ALL_BLOG_LOCALES) {
    const score = matchScore(locale, lines);
    if (score > bestScore) {
      best = locale;
      bestScore = score;
    }
  }
  return best;
}

function buildTemplateBundleRecord(): Record<BlogLocale, TemplateBundle> {
  const record: Record<BlogLocale, TemplateBundle> = {
    de: decodeBundle(BLOG_LOCALE_BUNDLES.de),
    en: decodeBundle(BLOG_LOCALE_BUNDLES.en),
    es: decodeBundle(BLOG_LOCALE_BUNDLES.es),
    es_la: decodeBundle(BLOG_LOCALE_BUNDLES.es_la),
    fr: decodeBundle(BLOG_LOCALE_BUNDLES.fr),
    it: decodeBundle(BLOG_LOCALE_BUNDLES.it),
    ptbr: decodeBundle(BLOG_LOCALE_BUNDLES.ptbr),
  };
  return record;
}

function buildTemplateMatcherRecord(
  bundles: Readonly<Record<BlogLocale, TemplateBundle>>,
): Record<BlogLocale, TemplateMatcher> {
  const record: Record<BlogLocale, TemplateMatcher> = {
    de: createTemplateMatcher(bundles.de),
    en: createTemplateMatcher(bundles.en),
    es: createTemplateMatcher(bundles.es),
    es_la: createTemplateMatcher(bundles.es_la),
    fr: createTemplateMatcher(bundles.fr),
    it: createTemplateMatcher(bundles.it),
    ptbr: createTemplateMatcher(bundles.ptbr),
  };
  return record;
}

/** How many lines of the log match at least one template for the locale. */
function matchScore(locale: BlogLocale, lines: readonly string[]): number {
  const matcher = blogTemplateMatchers[locale];
  let score = 0;
  for (const line of lines) {
    if (matcher.match(line) !== null) score += 1;
  }
  return score;
}
