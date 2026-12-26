import type { GlossaryDocumentSummary } from "@pokedojo/db";
import type { GlossaryCategory, GlossaryDoc } from "@pokedojo/types";

import fs from "fs";
import assert from "node:assert";
import path from "path";
import { fileURLToPath } from "url";

import { isRetiredGlossaryTerm } from "../../apps/ingest/src/context/glossary-hygiene.js";
import { TCG_GLOSSARY } from "../../apps/ingest/src/context/tcg-glossary.js";
import { parseGlossaryFile } from "../../apps/web/app/lib/frontmatter.js";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "../..");

export const WEB_GLOSSARY_DIR = path.join(ROOT_DIR, "apps/web/app/content/glossary");

type Discipline = NonNullable<GlossaryDoc["discipline"]>;
type GlossaryFrontmatter = ReturnType<typeof parseGlossaryFile>["frontmatter"];

const DISCIPLINE_TO_CATEGORY: Record<Discipline, GlossaryCategory> = {
  "Advanced Logic": "mechanic",
  "Game State": "mechanic",
  "Resource Management": "format",
  "Strategy": "slang",
};

const EXPECTED_GLOSSARY_MDX_FILES = [
  "board_state.mdx",
  "check-step-ko.mdx",
  "fail_search.mdx",
  "lethal.mdx",
  "liability.mdx",
  "pivot.mdx",
  "prize_mapping.mdx",
  "sequencing.mdx",
  "slot_conflict.mdx",
  "thinning.mdx",
  "uptrade.mdx",
] as const;

const EXPECTED_GLOSSARY_MDX_FILE_SET: ReadonlySet<string> = new Set(EXPECTED_GLOSSARY_MDX_FILES);
const EXPECTED_TCG_GLOSSARY_COUNT = 38;
const EXPECTED_CURATED_DOC_COUNT = 47;

export interface BuildSeedDocsOptions {
  readonly glossaryDir?: string;
  readonly now?: string;
  readonly tcgEntries?: readonly (typeof TCG_GLOSSARY)[number][];
}

export interface GlossarySyncPlan {
  readonly deletes: readonly string[];
  readonly upserts: readonly GlossaryDoc[];
}

export function buildSeedDocs(options: BuildSeedDocsOptions = {}): GlossaryDoc[] {
  const now = options.now ?? new Date().toISOString();
  const glossaryDir = options.glossaryDir ?? WEB_GLOSSARY_DIR;
  const tcgEntries = options.tcgEntries ?? TCG_GLOSSARY;
  if (tcgEntries.length !== EXPECTED_TCG_GLOSSARY_COUNT) {
    assert.fail(`Expected ${EXPECTED_TCG_GLOSSARY_COUNT} TCG glossary entries, got ${tcgEntries.length}`);
  }
  const docs = new Map<string, GlossaryDoc>();

  for (const entry of tcgEntries) {
    docs.set(entry.id, tcgEntryToDoc(entry, now));
  }

  const mdxIds = new Set<string>();
  for (const filePath of readMdxFiles(glossaryDir)) {
    const fileName = path.basename(filePath);
    const expectedId = fileName.slice(0, -".mdx".length);
    const { doc, frontmatter } = mdxFileToDoc(filePath, now);
    if (doc.id !== expectedId) {
      assert.fail(`Glossary MDX id mismatch for ${fileName}: expected ${expectedId}, got ${doc.id}`);
    }
    if (mdxIds.has(doc.id)) {
      assert.fail(`Duplicate glossary MDX id: ${doc.id}`);
    }
    mdxIds.add(doc.id);
    const existing = docs.get(doc.id);
    if (existing) {
      docs.set(doc.id, {
        ...existing,
        aliases: mergeAliases(existing.aliases, doc.aliases),
        contentMode: "mdxOverlay",
        definition: doc.definition || existing.definition,
        discipline: doc.discipline ?? existing.discipline,
        frequency: frontmatter.frequency ?? existing.frequency,
        name: doc.name || existing.name,
        related: doc.related,
        weight: frontmatter.weight ?? existing.weight,
      });
    } else {
      docs.set(doc.id, doc);
    }
  }

  if (docs.size !== EXPECTED_CURATED_DOC_COUNT) {
    assert.fail(`Expected ${EXPECTED_CURATED_DOC_COUNT} curated seed docs, built ${docs.size}`);
  }

  return [...docs.values()];
}

/**
 * Plan the seed reconciliation.
 *
 * Hidden extracted and draft docs are preserved unless they match a retired
 * term. Stale curated and verified docs absent from the curated seed set are
 * deleted so removals and renames are reproducible in every environment.
 */
export function planGlossarySync(
  existingDocs: readonly GlossaryDoc[],
  seedDocs: readonly GlossaryDoc[],
  existingSummaries: readonly GlossaryDocumentSummary[] = [],
): GlossarySyncPlan {
  const seedIds = new Set(seedDocs.map((doc) => doc.id));
  const existingById = new Map(existingDocs.map((doc) => [doc.id, doc]));
  const summaryIds = new Set(existingSummaries.map((summary) => summary.id));
  for (const id of summaryIds) {
    if (seedIds.has(id) && !existingById.has(id)) {
      assert.fail(`Cannot reconcile undecodable glossary document: ${id}`);
    }
  }
  const deletes = new Set<string>();
  const summaries = new Map<string, GlossaryDoc["confidence"] | undefined>();

  for (const summary of existingSummaries) {
    summaries.set(summary.id, summary.confidence);
  }
  for (const doc of existingDocs) {
    summaries.set(doc.id, doc.confidence);
  }

  for (const [id, confidence] of summaries) {
    if (seedIds.has(id)) continue;
    if (
      isRetiredGlossaryTerm(id) ||
      confidence === "curated" ||
      confidence === "verified"
    ) {
      deletes.add(id);
    }
  }

  const upserts: GlossaryDoc[] = [];
  for (const seed of seedDocs) {
    const existing = existingById.get(seed.id);
    if (!existing) {
      upserts.push(seed);
      continue;
    }

    upserts.push({
      ...seed,
      createdAt: existing.createdAt,
      frequency: existing.frequency,
      lastRefinedAt: existing.lastRefinedAt,
      sourceRefs: existing.sourceRefs,
      usageContexts: existing.usageContexts,
    });
  }

  return {
    deletes: [...deletes].sort(),
    upserts,
  };
}

function mdxFileToDoc(
  filePath: string,
  now: string,
): { readonly doc: GlossaryDoc; readonly frontmatter: GlossaryFrontmatter } {
  const { definition, frontmatter } = parseGlossaryFile(filePath);

  return {
    doc: {
      aliases: [...frontmatter.aliases],
      categories: [DISCIPLINE_TO_CATEGORY[frontmatter.category]],
      confidence: "curated",
      contentMode: "mdxOverlay",
      createdAt: now,
      definedBy: "human",
      definition,
      discipline: frontmatter.category,
      frequency: frontmatter.frequency ?? 0,
      id: frontmatter.id,
      lastRefinedAt: now,
      name: frontmatter.name,
      related: [...frontmatter.related],
      sourceRefs: [],
      usageContexts: [],
      weight: frontmatter.weight ?? 0.8,
    },
    frontmatter,
  };
}

function mergeAliases(existing: readonly string[], incoming: readonly string[]): string[] {
  const seen = new Set<string>();
  const aliases: string[] = [];
  for (const alias of [...existing, ...incoming]) {
    const key = alias.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    aliases.push(alias);
  }
  return aliases;
}

function readMdxFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    assert.fail(`Glossary MDX directory not found: ${dir}`);
  }
  const files = fs.readdirSync(dir).filter((file) => file.endsWith(".mdx"));
  if (files.length === 0) {
    assert.fail(`No glossary MDX files found in: ${dir}`);
  }
  const missing = EXPECTED_GLOSSARY_MDX_FILES.filter((file) => !files.includes(file));
  if (missing.length > 0) {
    assert.fail(`Missing glossary MDX files in ${dir}: ${missing.join(", ")}`);
  }
  const unexpected = files.filter((file) => !EXPECTED_GLOSSARY_MDX_FILE_SET.has(file)).sort();
  if (unexpected.length > 0) {
    assert.fail(`Unexpected glossary MDX files in ${dir}: ${unexpected.join(", ")}`);
  }
  return EXPECTED_GLOSSARY_MDX_FILES.map((file) => path.join(dir, file));
}

function tcgEntryToDoc(entry: (typeof TCG_GLOSSARY)[number], now: string): GlossaryDoc {
  return {
    aliases: [...entry.aliases],
    categories: [entry.category],
    confidence: "curated",
    contentMode: "plain",
    createdAt: now,
    definedBy: "human",
    definition: entry.definition,
    frequency: 0,
    id: entry.id,
    lastRefinedAt: now,
    name: entry.term,
    related: [],
    sourceRefs: [],
    usageContexts: [],
    weight: 0.9,
  };
}
