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
import * as cheerio from "cheerio";
import { Effect } from "effect";
import { mkdir, writeFile } from "node:fs/promises";
import * as path from "node:path";

import type { GeminiServiceApi } from "../summarize/gemini.js";
import type { RulesCategory } from "./rules-parser.js";

// --- Types ---

export interface NormalizeInput {
  readonly category: RulesCategory;
  readonly content: string;
  readonly contentHash: string;
  readonly isPdf: boolean;
  readonly llm?: GeminiServiceApi;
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
  format: string;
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

    // Generate markdown — use Gemini structuring for PDFs when available
    let markdown: string;
    if (input.isPdf && input.llm) {
      markdown = yield* geminiStructurePdf(input);
    } else if (input.isPdf) {
      markdown = pdfToMarkdownFallback(input);
    } else {
      markdown = htmlToMarkdown(input);
    }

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

  // Use cheerio to extract main content, stripping nav/footer/cookie banners
  const $ = cheerio.load(input.content);

  // DEBUG: log input size

  // Remove noise elements — be specific to avoid removing content wrappers
  $("script, style, nav, footer, header, iframe, noscript").remove();
  $(".cookie-banner, #onetrust-consent-sdk").remove();
  $("[class*=cookie-], [class*=consent-], [class*=privacy-policy], [id*=cookie], [id*=consent]").remove();

  // Find the best content area — pokemon.com uses various wrappers
  const contentSelectors = [
    "main",
    "article",
    "[role=main]",
    ".content-block",
    ".page-content",
    ".text-content",
    "#content",
    "[class*=content]",
  ];

  let rootSelector = "body";
  for (const sel of contentSelectors) {
    if ($(sel).length > 0 && $(sel).text().trim().length > 100) {
      rootSelector = sel;
      break;
    }
  }
  const root = $(rootSelector);

  // Walk the tree and convert to markdown
  const mdLines: string[] = [];
  const seenTexts = new Set<string>();

  root.find("h1, h2, h3, h4, h5, h6, p, li, table, tr").each(function () {
    const tag = this.tagName;
    const text = $(this).text().trim();
    if (!text) return;

    // Skip duplicate text we've already captured (e.g. <p> wrapping <li> content)
    if (seenTexts.has(text)) return;

    if (tag.startsWith("h") && tag.length === 2) {
      const level = Number(tag[1]);
      mdLines.push("");
      mdLines.push(`${"#".repeat(level)} ${text}`);
      mdLines.push("");
      seenTexts.add(text);
    } else if (tag === "li") {
      mdLines.push(`- ${text}`);
      seenTexts.add(text);
    } else if (tag === "p") {
      // Skip if this p's text is a subset of an already-seen li or heading
      const isDuplicate = [...seenTexts].some((seen) => seen.includes(text) || text.includes(seen));
      if (!isDuplicate) {
        mdLines.push(text);
        mdLines.push("");
        seenTexts.add(text);
      }
    } else if (tag === "tr") {
      const cells = $(this).find("td, th").map(function () {
        return $(this).text().trim();
      }).get();
      if (cells.length > 0) {
        mdLines.push(`| ${cells.join(" | ")} |`);
      }
    }
  });

  // Fallback: if structured extraction found very little, use raw text
  const structured = mdLines.join("\n").trim();
  if (structured.length < 50) {
    const fallback = root.text()
      .replace(/\n{3,}/g, "\n\n")
      .replace(/[ \t]+/g, " ")
      .trim();
    lines.push(fallback);
  } else {
    lines.push(structured);
  }

  return lines.join("\n").trim() + "\n";
}

/**
 * Parse banned card list HTML into structured entries.
 */
function parseBannedList(html: string): { cards: BannedCard[]; lastUpdated: string } {
  const cards: BannedCard[] = [];
  const $ = cheerio.load(html);

  // Remove scripts/styles
  $("script, style").remove();

  // Find content in article or body
  const content = $("article").length > 0 ? $("article") : $("body");
  let currentFormat = "Unknown";

  content.find("h1, h2, h3, li, p").each(function () {
    const text = $(this).text().trim();
    if (!text) return;

    const tag = this.tagName;

    // Detect format headings
    if (tag.startsWith("h")) {
      if (/standard/i.test(text)) currentFormat = "Standard";
      else if (/expanded/i.test(text)) currentFormat = "Expanded";
      return;
    }

    // Match cards: "Card Name (Set Info, Number)" or "Card Name (SET Number)"
    // Pokemon.com uses: "Archeops (Black & White—Noble Victories, 67/101; ...)"
    const cardMatch = /^([A-Z][A-Za-zé\s'.-]+?)\s*\((.+)\)\s*$/.exec(text);
    if (cardMatch) {
      const cardName = cardMatch[1].trim();
      // Extract first set reference
      const setInfo = cardMatch[2].split(";")[0].trim();
      const numMatch = /(\d+)\/(\d+)/.exec(setInfo);
      const codeMatch = /([A-Z]{2,5})\s*(\d+)/.exec(setInfo);

      cards.push({
        cardName,
        collectorNumber: numMatch ? numMatch[1] : (codeMatch ? codeMatch[2] : ""),
        format: currentFormat,
        setCode: codeMatch ? codeMatch[1] : setInfo.replace(/,.*/, "").trim(),
      });
    }
  });

  // Deduplicate by cardName + format
  const seen = new Set<string>();
  const uniqueCards = cards.filter((c) => {
    const key = `${c.cardName}|${c.format}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return {
    cards: uniqueCards,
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
  const $ = cheerio.load(html);
  $("script, style").remove();

  const content = $("article").length > 0 ? $("article") : $("body");

  // Parse table rows — promo legality uses tables with Card | Card Number | Legal Date
  content.find("tr").each(function () {
    const cells = $(this).find("td").map(function () {
      return $(this).text().trim();
    }).get();

    // Expect at least 2 columns: card name, promo code
    if (cells.length >= 2 && cells[0] && cells[1]) {
      // Skip header rows
      if (/^card$/i.test(cells[0])) return;
      promos.push({
        cardName: cells[0],
        promoCode: cells[1],
      });
    }
  });

  return {
    lastUpdated: new Date().toISOString(),
    promos,
  };
}

// --- Gemini PDF Structuring ---

const PDF_STRUCTURE_SYSTEM_PROMPT = `You are a document formatting assistant. Your job is to convert raw PDF-extracted text into clean, well-structured markdown.

Rules:
- Preserve ALL content faithfully — do not summarize, paraphrase, or omit anything
- Add markdown headings (#, ##, ###) matching the document's section hierarchy
- Convert numbered sections (e.g., "2.1 Event Eligibility") into markdown headings
- Convert bullet points (•) into markdown list items (- )
- Convert sub-bullets (indented "o" items) into indented list items (  - )
- Format any tables as markdown tables
- Remove page headers, footers, page numbers, and repeated navigation text
- Remove production/print marks (CMYK references, logo codes, document IDs like "P11219")
- Remove diagram layout labels (e.g., "PILE DISCARD DECK BENCH SPOT ACTIVE PRIZE CARDS") that describe card game zone positions visually
- Join lines that were split mid-sentence by PDF extraction (lines not ending in punctuation that continue on the next line)
- Preserve rule/section cross-references (e.g., "see Section 7.3.2")
- Use blank lines between paragraphs
- Do NOT add any commentary, notes, or explanations of your own`;

function buildPdfStructurePrompt(rawText: string, title: string): string {
  return `Convert the following raw PDF-extracted text from "${title}" into clean, well-structured markdown.

The text was extracted using pdfjs-dist which flattens all positional information into a single text stream per page. Page boundaries are marked with "--- Page N ---". Structure (headings, lists, paragraphs) must be inferred from textual patterns.

<raw_text>
${rawText}
</raw_text>

Output ONLY the structured markdown content. Do not include frontmatter or code fences.`;
}

/**
 * Use Gemini to restructure raw PDF text into clean markdown.
 * Falls back to regex-based approach on failure.
 */
function geminiStructurePdf(
  input: NormalizeInput,
): Effect.Effect<string, NormalizeError> {
  return Effect.gen(function* () {
    const llm = input.llm;
    if (!llm) {
      return pdfToMarkdownFallback(input);
    }

    yield* Effect.logInfo(
      `Calling Gemini to structure PDF: ${input.slug} (${input.content.length} chars)`,
    );

    const structured = yield* llm.generateContent({
      maxOutputTokens: 65536,
      model: "gemini-2.5-flash",
      prompt: buildPdfStructurePrompt(input.content, input.title),
      systemPrompt: PDF_STRUCTURE_SYSTEM_PROMPT,
    }).pipe(
      Effect.mapError((e) =>
        new NormalizeError(input.slug, `Gemini structuring failed: ${e._tag} - ${"message" in e ? e.message : "unknown"}`),
      ),
    );

    // Validate we got meaningful output
    if (structured.trim().length < 100) {
      yield* Effect.logWarning(
        `Gemini returned very short output for ${input.slug}, falling back to regex`,
      );
      return pdfToMarkdownFallback(input);
    }

    // Build final markdown with frontmatter
    const lines: string[] = [];
    lines.push("---");
    lines.push(`title: "${escapeFrontmatter(input.title)}"`);
    lines.push(`sourceUrl: "${input.sourceUrl}"`);
    lines.push(`contentHash: "${input.contentHash}"`);
    lines.push(`category: "${input.category}"`);
    lines.push("---");
    lines.push("");
    lines.push(structured.trim());
    lines.push("");

    return lines.join("\n");
  });
}

/**
 * Convert raw PDF text to markdown using regex heuristics (fallback).
 * Used when Gemini is unavailable or fails.
 */
function pdfToMarkdownFallback(input: NormalizeInput): string {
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

  // Replace page markers with segment breaks (triple newline ensures split)
  const cleanText = rawText.replace(/---\s*Page\s+\d+\s*---/g, "\n\n\n");

  // Split by triple+ spaces (PDF text uses these between logical blocks)
  const segments = cleanText
    .split(/\s{3,}/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  // Detect repeating headers/footers (segments appearing 3+ times are noise)
  const segmentCounts = new Map<string, number>();
  for (const seg of segments) {
    const normalized = seg.replace(/\d{4}/g, "YEAR").trim();
    segmentCounts.set(normalized, (segmentCounts.get(normalized) ?? 0) + 1);
  }

  for (const segment of segments) {
    // Skip repeating headers/footers
    const normalized = segment.replace(/\d{4}/g, "YEAR").trim();
    if ((segmentCounts.get(normalized) ?? 0) >= 3) continue;

    // Skip TOC entries (lines with dots like "Section .... 4")
    if (/\.{4,}/.test(segment)) continue;

    // Skip page numbers (standalone numbers)
    if (/^\d{1,3}$/.test(segment)) continue;

    // Skip TOC-style entries: "22 Appendix 1: ..." (page number + title)
    if (/^\d{1,3}\s{2,}/.test(segment) && segment.length < 80) continue;

    // Skip header/footer noise (very short uppercase fragments)
    if (segment.length < 4 && segment === segment.toUpperCase()) continue;

    // Detect section headings: "1.2 Section Title" or "1.2.3 Subsection"
    const sectionMatch = /^(\d+)\.(\d+)(?:\.(\d+))?\s+(.+)/.exec(segment);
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

    // Detect top-level sections: "1 Introduction"
    const topLevelMatch = /^(\d+)\s+([A-Z][A-Za-z\s&]+)$/.exec(segment);
    if (topLevelMatch && segment.length < 80) {
      lines.push("");
      lines.push(`# ${topLevelMatch[1]} ${topLevelMatch[2].trim()}`);
      lines.push("");
      continue;
    }

    // Detect all-caps headings (common in PDFs)
    if (segment === segment.toUpperCase() && segment.length < 60 && segment.length > 3 && !/\d/.test(segment)) {
      lines.push("");
      lines.push(`## ${titleCase(segment)}`);
      lines.push("");
      continue;
    }

    // Regular paragraph text
    lines.push(segment);
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
