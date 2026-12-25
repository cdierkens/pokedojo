#!/usr/bin/env npx tsx
/**
 * Seeds the Firestore glossary collection from existing data sources:
 * 1. tcg-glossary.ts (hardcoded) → confidence: "curated"
 * 2. Hand-written MDX → confidence: "curated", contentMode: "mdxOverlay"
 * 3. Generated MDX → confidence: "extracted"
 *
 * Usage:
 *   pnpm tsx scripts/seed-glossary-firestore.mts
 *
 * Expects GOOGLE_APPLICATION_CREDENTIALS or gcloud auth in environment.
 */
import type { GlossaryCategory, GlossaryDoc } from "@pokedojo/types";

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import { getDb } from "@pokedojo/db";

import { TCG_GLOSSARY } from "../apps/ingest/src/context/tcg-glossary.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const WEB_GLOSSARY_DIR = path.join(ROOT, "apps/web/app/content/glossary");
const GENERATED_GLOSSARY_DIR = path.join(ROOT, "apps/web/app/content/glossary-generated");

const VALID_CATEGORIES: readonly GlossaryCategory[] = ["mechanic", "card-verb", "format", "slang"];

type Discipline = NonNullable<GlossaryDoc["discipline"]>;

const VALID_DISCIPLINES: readonly Discipline[] = [
  "Advanced Logic",
  "Game State",
  "Resource Management",
  "Strategy",
];

function isDiscipline(val: unknown): val is Discipline {
  return typeof val === "string" && (VALID_DISCIPLINES as readonly string[]).includes(val);
}

function isValidCategory(val: unknown): val is GlossaryCategory {
  return typeof val === "string" && (VALID_CATEGORIES as readonly string[]).includes(val);
}

function tcgEntryToDoc(entry: (typeof TCG_GLOSSARY)[number]): GlossaryDoc {
  return {
    aliases: [...entry.aliases],
    categories: [entry.category],
    confidence: "curated",
    contentMode: "plain",
    createdAt: new Date().toISOString(),
    definedBy: "human",
    definition: entry.definition,
    frequency: 0,
    id: entry.id,
    lastRefinedAt: new Date().toISOString(),
    name: entry.term,
    related: [],
    sourceRefs: [],
    usageContexts: [],
    weight: 0.9,
  };
}

function parseFrontmatter(fileContent: string): { content: string; data: Record<string, unknown> } {
  const match = fileContent.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) return { content: fileContent, data: {} };
  const [, yaml, content] = match;
  const data: Record<string, unknown> = {};
  for (const line of yaml.split("\n")) {
    const kv = line.match(/^(\w+):\s*(.+)$/);
    if (!kv) continue;
    const [, key, rawVal] = kv;
    let val: unknown = rawVal;
    // Parse arrays like ["a", "b"]
    if (rawVal.startsWith("[")) {
      val = rawVal.replace(/^\[|\]$/g, "").split(",").map(s => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    } else if (rawVal.match(/^\d+(\.\d+)?$/)) {
      val = Number(rawVal);
    } else {
      val = rawVal.replace(/^["']|["']$/g, "");
    }
    data[key] = val;
  }
  return { content, data };
}

function mdxFileToDoc(filePath: string, confidence: "curated" | "extracted"): GlossaryDoc {
  const fileContent = fs.readFileSync(filePath, "utf8");
  const { content, data } = parseFrontmatter(fileContent);
  const definition = content
    .replace(/^#\s+.*$/m, "")
    .replace(/^##.*$/gm, "")
    .trim()
    .split("\n")[0] ?? "";

  const categories: GlossaryCategory[] = [];
  const rawCategory = data.category;
  if (isValidCategory(rawCategory)) {
    categories.push(rawCategory);
  } else {
    categories.push("mechanic");
  }

  return {
    aliases: Array.isArray(data.aliases) ? data.aliases : [],
    categories,
    confidence,
    contentMode: confidence === "curated" ? "mdxOverlay" : "plain",
    createdAt: new Date().toISOString(),
    definedBy: confidence === "curated" ? "human" : "llm",
    definition,
    discipline: isDiscipline(rawCategory) ? rawCategory : undefined,
    frequency: typeof data.frequency === "number" ? data.frequency : 0,
    id: String(data.id),
    lastRefinedAt: new Date().toISOString(),
    name: String(data.name),
    related: Array.isArray(data.related) ? data.related : [],
    sourceRefs: [],
    usageContexts: [],
    weight: typeof data.weight === "number" ? data.weight : (confidence === "curated" ? 0.8 : 0.3),
  };
}

function readMdxDir(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".mdx")).map((f) => path.join(dir, f));
}

function buildSeedDocs(): GlossaryDoc[] {
  const docs = new Map<string, GlossaryDoc>();

  // 1. TCG glossary (curated, highest priority)
  for (const entry of TCG_GLOSSARY) {
    docs.set(entry.id, tcgEntryToDoc(entry));
  }

  // 2. Hand-written MDX (curated, overlays TCG entries if same ID)
  for (const filePath of readMdxDir(WEB_GLOSSARY_DIR)) {
    const doc = mdxFileToDoc(filePath, "curated");
    if (docs.has(doc.id)) {
      const existing = docs.get(doc.id)!;
      docs.set(doc.id, {
        ...existing,
        aliases: doc.aliases.length > 0 ? doc.aliases : existing.aliases,
        contentMode: "mdxOverlay",
        definition: doc.definition || existing.definition,
        discipline: doc.discipline ?? existing.discipline,
        frequency: doc.frequency,
        name: doc.name || existing.name,
        related: doc.related,
        weight: doc.weight,
      });
    } else {
      docs.set(doc.id, doc);
    }
  }

  // 3. Generated MDX (extracted, only if not already present)
  for (const filePath of readMdxDir(GENERATED_GLOSSARY_DIR)) {
    const doc = mdxFileToDoc(filePath, "extracted");
    if (!docs.has(doc.id)) {
      docs.set(doc.id, doc);
    }
  }

  return [...docs.values()];
}

// --- CLI execution ---
async function main() {
  const db = getDb();
  const allDocs = buildSeedDocs();

  console.log(`Seeding ${allDocs.length} glossary terms to Firestore...`);

  const BATCH_SIZE = 400;
  for (let i = 0; i < allDocs.length; i += BATCH_SIZE) {
    const chunk = allDocs.slice(i, i + BATCH_SIZE);
    const batch = db.batch();
    for (const doc of chunk) {
      const ref = db.collection("glossary").doc(doc.id);
      batch.set(ref, { ...doc }, { merge: true });
    }
    await batch.commit();
    console.log(`  Batch ${Math.floor(i / BATCH_SIZE) + 1}: wrote ${chunk.length} terms`);
  }

  console.log(`Done. Seeded ${allDocs.length} terms.`);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
