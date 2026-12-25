import { Schema as S } from "effect";
import fs from "fs";
import matter from "gray-matter";

/**
 * Article frontmatter schema — source of truth for MDX metadata.
 */
export const ArticleFrontmatterSchema = S.Struct({
  category: S.optional(S.String).pipe(S.withDecodingDefault(() => "General")),
  description: S.optional(S.String).pipe(S.withDecodingDefault(() => "")),
  publishedAt: S.optional(S.String).pipe(S.withDecodingDefault(() => "")),
  title: S.optional(S.String).pipe(S.withDecodingDefault(() => "")),
});

export type ArticleFrontmatter = S.Schema.Type<typeof ArticleFrontmatterSchema>;

/**
 * Glossary concept frontmatter schema — for glossary MDX files.
 */
export const GlossaryFrontmatterSchema = S.Struct({
  aliases: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
  category: S.optional(S.Literal("Game State", "Strategy", "Advanced Logic", "Resource Management")).pipe(
    S.withDecodingDefault(() => "Game State" as const),
  ),
  frequency: S.optional(S.Number),
  id: S.String,
  name: S.String,
  related: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
  weight: S.optional(S.Number),
});

export type GlossaryFrontmatter = S.Schema.Type<typeof GlossaryFrontmatterSchema>;

/**
 * Guide chapter frontmatter schema — source of truth for guide MDX metadata.
 */
export const GuideFrontmatterSchema = S.Struct({
  chapter: S.Number,
  description: S.optional(S.String).pipe(S.withDecodingDefault(() => "")),
  guide: S.Literal("build", "learn", "play"),
  title: S.String,
});

export type GuideFrontmatter = S.Schema.Type<typeof GuideFrontmatterSchema>;

const decodeArticleFrontmatter = S.decodeUnknownSync(ArticleFrontmatterSchema);
const decodeGlossaryFrontmatter = S.decodeUnknownSync(GlossaryFrontmatterSchema);
const decodeGuideFrontmatter = S.decodeUnknownSync(GuideFrontmatterSchema);

/**
 * Parse an article MDX file and return typed frontmatter + content.
 */
export function parseArticleFile(filePath: string) {
  const fileContent = fs.readFileSync(filePath, "utf8");
  const { content, data } = matter(fileContent);
  const frontmatter = decodeArticleFrontmatter(data);
  return { content, frontmatter };
}

/**
 * Parse a glossary MDX file and return typed frontmatter + definition content.
 */
export function parseGlossaryFile(filePath: string) {
  const fileContent = fs.readFileSync(filePath, "utf8");
  const { content, data } = matter(fileContent);
  const frontmatter = decodeGlossaryFrontmatter(data);
  const body = content.replace(/^#\s+.*$/m, "").trim();
  const definition = body.split(/\n\s*\n/, 1)[0]?.trim() ?? "";
  return { definition, frontmatter };
}

/**
 * Parse a guide MDX file and return typed frontmatter + content.
 */
export function parseGuideFile(filePath: string) {
  const fileContent = fs.readFileSync(filePath, "utf8");
  const { content, data } = matter(fileContent);
  const frontmatter = decodeGuideFrontmatter(data);
  return { content, frontmatter };
}
