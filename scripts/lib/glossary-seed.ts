import type { GlossaryCategory, GlossaryDoc } from "@pokedojo/types";

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import { isRetiredGlossaryId, RETIRED_GLOSSARY_IDS } from "../../apps/ingest/src/context/glossary-hygiene.js";
import { TCG_GLOSSARY } from "../../apps/ingest/src/context/tcg-glossary.js";
import { parseGlossaryFile } from "../../apps/web/app/lib/frontmatter.js";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "../..");

export const WEB_GLOSSARY_DIR = path.join(ROOT_DIR, "apps/web/app/content/glossary");
export const GENERATED_GLOSSARY_DIR = path.join(ROOT_DIR, "apps/web/app/content/glossary-generated");

type Discipline = NonNullable<GlossaryDoc["discipline"]>;
type GlossaryFrontmatter = ReturnType<typeof parseGlossaryFile>["frontmatter"];

const DISCIPLINE_TO_CATEGORY: Record<Discipline, GlossaryCategory> = {
  "Advanced Logic": "mechanic",
  "Game State": "mechanic",
  "Resource Management": "format",
  "Strategy": "slang",
};

export interface BuildSeedDocsOptions {
  readonly generatedDir?: string;
  readonly glossaryDir?: string;
  readonly now?: string;
}

export interface GlossaryDocumentSummary {
  readonly confidence?: GlossaryDoc["confidence"];
  readonly id: string;
}

export interface GlossarySyncPlan {
  readonly deletes: readonly string[];
  readonly upserts: readonly GlossaryDoc[];
}

export function buildSeedDocs(options: BuildSeedDocsOptions = {}): GlossaryDoc[] {
  const now = options.now ?? new Date().toISOString();
  const glossaryDir = options.glossaryDir ?? WEB_GLOSSARY_DIR;
  const generatedDir = options.generatedDir ?? GENERATED_GLOSSARY_DIR;
  const docs = new Map<string, GlossaryDoc>();

  for (const entry of TCG_GLOSSARY) {
    docs.set(entry.id, tcgEntryToDoc(entry, now));
  }

  for (const filePath of readMdxFiles(glossaryDir)) {
    const { doc, frontmatter } = mdxFileToDoc(filePath, "curated", now);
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

  for (const filePath of readMdxFiles(generatedDir)) {
    const { doc } = mdxFileToDoc(filePath, "extracted", now);
    if (isRetiredGlossaryId(doc.id) || docs.has(doc.id)) continue;
    docs.set(doc.id, doc);
  }

  return [...docs.values()];
}

/**
 * Plan the seed reconciliation.
 *
 * Hidden extracted and draft docs are preserved unless they are explicitly
 * retired. Stale curated and verified docs absent from the curated seed set are
 * deleted so removals and renames are reproducible in every environment.
 */
export function planGlossarySync(
  existingDocs: readonly GlossaryDoc[],
  seedDocs: readonly GlossaryDoc[],
  existingSummaries: readonly GlossaryDocumentSummary[] = [],
): GlossarySyncPlan {
  const seedIds = new Set(seedDocs.map((doc) => doc.id));
  const existingById = new Map(existingDocs.map((doc) => [doc.id, doc]));
  const deletes = new Set<string>();
  const summaries = new Map<string, GlossaryDoc["confidence"] | undefined>();

  for (const summary of existingSummaries) {
    summaries.set(summary.id, summary.confidence);
  }
  for (const doc of existingDocs) {
    summaries.set(doc.id, doc.confidence);
  }

  for (const id of RETIRED_GLOSSARY_IDS) {
    if (!seedIds.has(id)) deletes.add(id);
  }

  for (const [id, confidence] of summaries) {
    if (seedIds.has(id)) continue;
    if (
      isRetiredGlossaryId(id) ||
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
    if (seed.confidence === "extracted") {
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
  confidence: "curated" | "extracted",
  now: string,
): { readonly doc: GlossaryDoc; readonly frontmatter: GlossaryFrontmatter } {
  const { definition, frontmatter } = parseGlossaryFile(filePath);

  return {
    doc: {
      aliases: [...frontmatter.aliases],
      categories: [DISCIPLINE_TO_CATEGORY[frontmatter.category]],
      confidence,
      contentMode: confidence === "curated" ? "mdxOverlay" : "plain",
      createdAt: now,
      definedBy: confidence === "curated" ? "human" : "llm",
      definition,
      discipline: frontmatter.category,
      frequency: frontmatter.frequency ?? 0,
      id: frontmatter.id,
      lastRefinedAt: now,
      name: frontmatter.name,
      related: [...frontmatter.related],
      sourceRefs: [],
      usageContexts: [],
      weight: frontmatter.weight ?? (confidence === "curated" ? 0.8 : 0.3),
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
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((file) => file.endsWith(".mdx")).map((file) => path.join(dir, file));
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
