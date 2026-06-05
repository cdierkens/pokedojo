/**
 * Rules normalizer — transforms raw extracted text into structured
 * markdown and JSON output for the knowledge base.
 *
 * Handles two categories:
 * 1. PDF documents (rulebook, handbooks) → markdown with section headings
 * 2. HTML documents (banned list, promo legality) → markdown + JSON
 *
 * Output is written to docs/knowledge/rules/ and docs/knowledge/tournament/
 */
import { Effect } from "effect";
import { mkdir, writeFile } from "node:fs/promises";
import * as path from "node:path";

import type { RulesCategory } from "./rules-parser.js";

// --- Types ---

export interface NormalizeInput {
  readonly category: RulesCategory;
  readonly content: string;
  readonly contentHash: string;
  readonly isPdf: boolean;
  readonly slug: string;
  readonly sourceUrl: string;
  readonly title: string;
}

export interface NormalizeResult {
  readonly filesWritten: string[];
  readonly slug: string;
}

export class NormalizeError {
  readonly _tag = "NormalizeError";
  constructor(
    readonly slug: string,
    readonly reason: string,
  ) {}
}

// --- Constants ---

const KNOWLEDGE_ROOT = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "docs",
  "knowledge",
);

const CATEGORY_TO_DIR: Record<RulesCategory, string> = {
  "banned-list": "rules",
  errata: "rules",
  "general-policy": "tournament",
  legality: "tournament",
  rulebook: "rules",
  "tournament-handbook": "tournament",
};

// --- Public API ---

interface BannedCard {
  cardName: string;
  collectorNumber?: string;
  format: "all" | "expanded" | "standard";
  setCode: string;
}

// --- PDF → Markdown ---

interface ErrataEntry {
  cardName: string;
  collectorNumber?: string;
  correction: string;
  setCode: string;
}

// --- HTML → Markdown ---

interface PromoEntry {
  cardName: string;
  promoCode: string;
}

// --- HTML → JSON ---

/**
 * Normalize a rules document into markdown (and optionally JSON).
 * Writes output files to docs/knowledge/.
 */
export function normalizeRulesDocument(
  input: NormalizeInput,
): Effect.Effect<NormalizeResult, NormalizeError> {
  return Effect.gen(function* () {
    const dir = path.join(KNOWLEDGE_ROOT, CATEGORY_TO_DIR[input.category]);

    yield* Effect.tryPromise({
      catch: () => new NormalizeError(input.slug, `Failed to create dir: ${dir}`),
      try: () => mkdir(dir, { recursive: true }),
    });

    const filesWritten: string[] = [];

    // Generate markdown
    const markdown = input.isPdf
      ? pdfToMarkdown(input)
      : htmlToMarkdown(input);

    const mdPath = path.join(dir, `${input.slug}.md`);
    yield* Effect.tryPromise({
      catch: () => new NormalizeError(input.slug, `Failed to write ${mdPath}`),
      try: () => writeFile(mdPath, markdown, "utf-8"),
    });
    filesWritten.push(mdPath);

    // Generate JSON for structured documents
    if (input.category === "banned-list" || input.category === "errata" || input.category === "legality") {
      const json = htmlToJson(input);
      if (json) {
        const jsonPath = path.join(dir, `${input.slug}.json`);
        yield* Effect.tryPromise({
          catch: () => new NormalizeError(input.slug, `Failed to write ${jsonPath}`),
          try: () => writeFile(jsonPath, JSON.stringify(json, null, 2), "utf-8"),
        });
        filesWritten.push(jsonPath);
      }
    }

    yield* Effect.logInfo(
      `Normalized ${input.slug}: ${filesWritten.length} files written`,
    );

    return { filesWritten, slug: input.slug };
  });
}

function detectFormat(html: string, position: number): "all" | "expanded" | "standard" {
  // Look backwards from position for format context
  const before = html.slice(Math.max(0, position - 200), position).toLowerCase();
  if (before.includes("standard")) return "standard";
  if (before.includes("expanded")) return "expanded";
  return "all";
}

function escapeFrontmatter(s: string): string {
  return s.replace(/"/g, '\\"');
}

/**
 * Parse HTML structured data into typed JSON for programmatic use.
 */
function htmlToJson(input: NormalizeInput): unknown {
  if (input.category === "banned-list") {
    return parseBannedList(input.content);
  }
  if (input.category === "legality") {
    return parsePromoLegality(input.content);
  }
  if (input.category === "errata") {
    return parseErrata(input.content);
  }
  return null;
}

/**
 * Convert HTML content to markdown for banned list / promo legality pages.
 */
function htmlToMarkdown(input: NormalizeInput): string {
  const lines: string[] = [];

  // Frontmatter
  lines.push("---");
  lines.push(`title: "${escapeFrontmatter(input.title)}"`);
  lines.push(`sourceUrl: "${input.sourceUrl}"`);
  lines.push(`lastScraped: "${new Date().toISOString()}"`);
  lines.push(`contentHash: "${input.contentHash}"`);
  lines.push(`category: "${input.category}"`);
  lines.push("---");
  lines.push("");

  // For HTML content, strip tags and format as markdown
  // The HTML from BrowserScraper is full page HTML — extract meaningful content
  const textContent = stripHtmlToText(input.content);
  lines.push(textContent);

  return lines.join("\n").trim() + "\n";
}

/**
 * Parse banned card list HTML into structured entries.
 */
function parseBannedList(html: string): { cards: BannedCard[]; lastUpdated: string } {
  const cards: BannedCard[] = [];

  // Look for card name patterns: "Card Name (SET 123)"
  const cardPattern = /([A-Z][A-Za-z\s'.-]+?)\s*\(([A-Z]{2,5})\s*(\d+)\)/g;
  let match: null | RegExpExecArray = null;

  while ((match = cardPattern.exec(html)) !== null) {
    cards.push({
      cardName: match[1].trim(),
      collectorNumber: match[3],
      format: detectFormat(html, match.index),
      setCode: match[2],
    });
  }

  return {
    cards,
    lastUpdated: new Date().toISOString(),
  };
}

/**
 * Parse errata PDF/HTML into structured entries.
 */
function parseErrata(content: string): { entries: ErrataEntry[]; lastUpdated: string } {
  const entries: ErrataEntry[] = [];

  // Errata typically lists: Card Name (SET #) - correction description
  const errataPattern = /([A-Z][A-Za-z\s'.-]+?)\s*\(([A-Z]{2,5})\s*(\d+)\)\s*[-–:]\s*(.+?)(?:\n|$)/g;
  let match: null | RegExpExecArray = null;

  while ((match = errataPattern.exec(content)) !== null) {
    entries.push({
      cardName: match[1].trim(),
      collectorNumber: match[3],
      correction: match[4].trim(),
      setCode: match[2],
    });
  }

  return {
    entries,
    lastUpdated: new Date().toISOString(),
  };
}

// --- Helpers ---

/**
 * Parse promo card legality HTML.
 */
function parsePromoLegality(html: string): { lastUpdated: string; promos: PromoEntry[] } {
  const promos: PromoEntry[] = [];

  // Promo entries typically follow pattern: "SWSH001 Card Name - Legal Date"
  const promoPattern = /([A-Z]{2,5}\d{3,4})\s+([A-Za-z\s'.-]+?)(?:\s*[-–]\s*(.+?))?(?:\n|$)/g;
  let match: null | RegExpExecArray = null;

  while ((match = promoPattern.exec(html)) !== null) {
    promos.push({
      cardName: match[2].trim(),
      promoCode: match[1],
    });
  }

  return {
    lastUpdated: new Date().toISOString(),
    promos,
  };
}

/**
 * Convert raw PDF text to well-structured markdown.
 * Detects section numbers (1.1, 1.2, etc.) and promotes them to headings.
 */
function pdfToMarkdown(input: NormalizeInput): string {
  const lines: string[] = [];

  // Frontmatter
  lines.push("---");
  lines.push(`title: "${escapeFrontmatter(input.title)}"`);
  lines.push(`sourceUrl: "${input.sourceUrl}"`);
  lines.push(`lastScraped: "${new Date().toISOString()}"`);
  lines.push(`contentHash: "${input.contentHash}"`);
  lines.push(`category: "${input.category}"`);
  lines.push("---");
  lines.push("");

  // Process raw text into structured markdown
  const rawText = input.content;

  // Split by page markers from our extractor
  const pages = rawText.split(/\n--- Page \d+ ---\n/);

  for (const page of pages) {
    if (!page.trim()) continue;

    // Split by sentence boundaries (rough heuristic for PDF text)
    const segments = page
      .split(/\s{3,}/) // PDF text often has multiple spaces between sections
      .filter((s) => s.trim().length > 0);

    for (const segment of segments) {
      const trimmed = segment.trim();
      if (!trimmed) continue;

      // Detect section headings: "1.2 Section Title" or "1.2.3 Subsection"
      const sectionMatch = /^(\d+)\.(\d+)(?:\.(\d+))?\s+(.+)/.exec(trimmed);
      if (sectionMatch) {
        const depth = sectionMatch[3] ? "###" : "##";
        const number = sectionMatch[3]
          ? `${sectionMatch[1]}.${sectionMatch[2]}.${sectionMatch[3]}`
          : `${sectionMatch[1]}.${sectionMatch[2]}`;
        lines.push("");
        lines.push(`${depth} ${number} ${sectionMatch[4]}`);
        lines.push("");
        continue;
      }

      // Detect top-level sections: "1 Introduction" or "SECTION 1"
      const topLevelMatch = /^(\d+)\s+([A-Z][A-Za-z\s]+)$/.exec(trimmed);
      if (topLevelMatch && trimmed.length < 80) {
        lines.push("");
        lines.push(`# ${topLevelMatch[1]} ${topLevelMatch[2].trim()}`);
        lines.push("");
        continue;
      }

      // Detect all-caps headings (common in PDFs)
      if (trimmed === trimmed.toUpperCase() && trimmed.length < 60 && trimmed.length > 3) {
        lines.push("");
        lines.push(`## ${titleCase(trimmed)}`);
        lines.push("");
        continue;
      }

      // Regular paragraph text
      lines.push(trimmed);
    }
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/h[1-6]>/gi, "\n\n")
    .replace(/<h([1-6])[^>]*>/gi, (_, level) => "#".repeat(Number(level)) + " ")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
