/**
 * Template Matcher
 *
 * Compiles PTCG Live battle-log templates (e.g. `[playerName] played
 * [cardName] to the Bench.`) into anchored named-capture regexes, then
 * matches lines against the whole set in specificity order.
 *
 * A "template" is any string with `[placeholderName]` slots. The set
 * that ships with this module is the English `blog_loc_*` bundle
 * observed in PTCG Live's public localization cache — the strings any
 * user sees when they click the in-app "Copy Log" button.
 *
 * Specificity: sort by the number of *literal* (non-placeholder)
 * characters, descending. That way `[X] is now in the Active Spot.`
 * (many literal chars, one placeholder) beats `[X] is now [Y].` (fewer
 * literal chars, two placeholders) when both would match a line.
 */

import { Schema as S } from "effect";

import blogTemplatesJson from "./templates/blog-templates.en.json" with {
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
)(blogTemplatesJson);

/** Default matcher backed by the shipped English template bundle. */
export const defaultTemplateMatcher: TemplateMatcher =
  createTemplateMatcher(englishBlogTemplates);
