/* eslint-disable no-console */
/**
 * Meta Analysis for Kata Authoring.
 *
 * Reads the latest limitless deck_list rows from BigQuery
 * and Firestore `archetype_profiles` to produce a ranked markdown report identifying
 * universal staples, tech pieces, and archetype signatures for hand-authoring Katas.
 *
 * Usage:
 *   pnpm --filter @pokedojo/ingest analyze-meta-for-katas
 *   pnpm --filter @pokedojo/ingest analyze-meta-for-katas --since=60 --out=docs/analysis/foo.md
 */

import type { ArchetypeProfile, DeckCard, Decklist } from "@pokedojo/logic/meta-analysis";

import { BigQuery } from "@google-cloud/bigquery";
import { Firestore } from "@google-cloud/firestore";
import {
  computeTechPieces,
  computeUniversalStaples,
  rankArchetypes,
  renderReport,
} from "@pokedojo/logic/meta-analysis";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { latestRawItems, rawItemsTableFromEnv } from "../bigquery/raw-items.js";

interface Args {
  out: string;
  since: number;
}

const MAX_STALENESS_DAYS = 21;
const REPO_ROOT = resolve(import.meta.dirname, "..", "..", "..", "..");

function decodeArchetypeProfile(id: string, data: Record<string, unknown>): ArchetypeProfile | null {
  const archetype = typeof data.archetype === "string" ? data.archetype : id;
  const raw = data.signatureCards;
  if (!Array.isArray(raw)) return { archetype, signatureCards: [] };
  const signatureCards: { name: string }[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const rec: Record<string, unknown> = { ...entry };
    if (typeof rec.name === "string") signatureCards.push({ name: rec.name });
  }
  return { archetype, signatureCards };
}

function decodeCards(raw: unknown): DeckCard[] {
  if (!Array.isArray(raw)) return [];
  const out: DeckCard[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const rec: Record<string, unknown> = { ...entry };
    const name = typeof rec.name === "string" ? rec.name : null;
    const count = typeof rec.count === "number" ? rec.count : null;
    const category = rec.category;
    if (name === null || count === null) continue;
    if (category !== "pokemon" && category !== "trainer" && category !== "energy") continue;
    out.push({ category, count, name });
  }
  return out;
}

function decodeDecklist(row: Record<string, unknown>): Decklist | null {
  const raw = row.metadata;
  const meta: unknown = typeof raw === "string" ? safeJsonParse(raw) : raw;
  if (typeof meta !== "object" || meta === null) return null;
  const rec: Record<string, unknown> = { ...meta };
  const archetype = typeof rec.archetype === "string" ? rec.archetype : null;
  if (archetype === null) return null;
  const cards = decodeCards(rec.cards);
  if (cards.length === 0) return null;
  const placement = typeof rec.placement === "number" ? rec.placement : null;
  const tournamentName = typeof rec.tournament_name === "string" ? rec.tournament_name : undefined;
  return { archetype, cards, placement, tournamentName };
}

async function main(): Promise<void> {
  const { out, since } = parseArgs();
  console.log(`📊 Analyzing meta for kata authoring (last ${since} days)...`);

  const bq = new BigQuery();
  const firestore = new Firestore();

  console.log(`  Fetching decklists from BigQuery...`);
  const decks = latestRawItems(rawItemsTableFromEnv(), {
    contentTypes: ["deck_list"],
    ingestedSince: new Date(Date.now() - since * 24 * 60 * 60 * 1000),
    sources: ["limitless"],
  });
  const [rows] = await bq.query({
    params: decks.params,
    query: `
      SELECT metadata, ingested_at, JSON_VALUE(metadata, "$.tournament_name") AS tournament_name
      FROM ${decks.sql}
    `,
  });
  console.log(`    → ${rows.length} rows`);

  const decklists: Decklist[] = [];
  let latestIngest = new Date(0);
  const tournamentNames = new Set<string>();
  for (const row of rows) {
    const rec: Record<string, unknown> = { ...row };
    const decoded = decodeDecklist(rec);
    if (decoded !== null) {
      decklists.push(decoded);
      if (typeof rec.tournament_name === "string") tournamentNames.add(rec.tournament_name);
    }
    const ingestedIso = toIsoString(rec.ingested_at);
    const dt = new Date(ingestedIso);
    if (!Number.isNaN(dt.getTime()) && dt > latestIngest) latestIngest = dt;
  }
  console.log(`    → ${decklists.length} decklists parsed, ${tournamentNames.size} tournaments`);

  const stalenessDays = (Date.now() - latestIngest.getTime()) / (1000 * 60 * 60 * 24);
  if (stalenessDays > MAX_STALENESS_DAYS) {
    console.error(
      `Latest decklist ingest is ${stalenessDays.toFixed(1)} days old (> ${MAX_STALENESS_DAYS} day threshold). Kick a Limitless ingest run before generating the report.`,
    );
    process.exit(1);
  }

  console.log(`  Fetching archetype profiles from Firestore...`);
  const profilesSnap = await firestore.collection("archetype_profiles").get();
  const profiles: ArchetypeProfile[] = [];
  for (const doc of profilesSnap.docs) {
    const p = decodeArchetypeProfile(doc.id, doc.data());
    if (p !== null) profiles.push(p);
  }
  console.log(`    → ${profiles.length} profiles`);

  console.log(`  Computing analysis...`);
  const archetypes = rankArchetypes(decklists);
  const staples = computeUniversalStaples(decklists, { threshold: 0.7, tier1Size: 10 });
  const techPieces = computeTechPieces(decklists, profiles, {
    maxCopies: 2,
    minCopies: 1,
    minInclusion: 0.4,
  });
  console.log(
    `    → ${archetypes.length} archetypes, ${staples.length} staples, ${techPieces.length} tech pieces`,
  );

  const markdown = renderReport({
    archetypes,
    generatedAt: new Date().toISOString(),
    latestIngest: latestIngest.toISOString(),
    profiles,
    since,
    staples,
    techPieces,
    totalDecklists: decklists.length,
    tournamentCount: tournamentNames.size,
  });

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, markdown, "utf8");
  console.log(`\n✅ Report written to ${out}`);
}

function parseArgs(): Args {
  const args = process.argv.slice(2);
  const since = Number(args.find((a) => a.startsWith("--since="))?.slice(8) ?? 90);
  const today = new Date().toISOString().slice(0, 10);
  const defaultOut = join(REPO_ROOT, "docs", "analysis", `${today}-meta-katas.md`);
  const outArg = args.find((a) => a.startsWith("--out="))?.slice(6);
  const out = outArg === undefined ? defaultOut : resolve(process.cwd(), outArg);
  return { out, since };
}

function safeJsonParse(raw: string): null | unknown {
  // eslint-disable-next-line no-restricted-syntax -- Intentional: guarded parse; failure is expected data-quality noise.
  try {
    return JSON.parse(raw);
     
  } catch {
    return null;
  }
}

function toIsoString(v: unknown): string {
  if (v === null || v === undefined) return "unknown";
  if (typeof v === "object" && "value" in v) {
    const inner: unknown = Reflect.get(v, "value");
    return typeof inner === "string" ? inner : String(inner);
  }
  return String(v);
}

main().catch((err: unknown) => {
  console.error("Fatal:", err);
  process.exit(1);
});
