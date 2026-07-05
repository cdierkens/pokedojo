/* eslint-disable no-console */
/**
 * Meta Analysis for Kata Authoring.
 *
 * Reads BigQuery `pokedojo_ingest.raw_items` (source=limitless, content_type=deck_list)
 * and Firestore `archetype_profiles` to produce a ranked markdown report identifying
 * universal staples, tech pieces, and archetype signatures for hand-authoring Katas.
 *
 * Usage:
 *   pnpm --filter @pokedojo/ingest analyze-meta-for-katas
 *   pnpm --filter @pokedojo/ingest analyze-meta-for-katas --since=60 --out=docs/analysis/foo.md
 */
import { BigQuery } from "@google-cloud/bigquery";
import { Firestore } from "@google-cloud/firestore";
import { join } from "node:path";

interface Args {
  out: string;
  since: number;
}

async function main(): Promise<void> {
  const { out, since } = parseArgs();
  console.log(`📊 Analyzing meta for kata authoring (last ${since} days)...`);

  const bq = new BigQuery();
  const firestore = new Firestore();

  const [rows] = await bq.query({
    params: { since },
    query: `
      SELECT COUNT(*) AS n, MAX(ingested_at) AS latest
      FROM \`pokedojo_ingest.raw_items\`
      WHERE source = 'limitless'
        AND content_type = 'deck_list'
        AND ingested_at >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @since DAY)
    `,
  });
  const first: unknown = rows[0];
  console.log(`  BQ decklists (last ${since}d): ${JSON.stringify(first)}`);

  const profilesSnap = await firestore.collection("archetype_profiles").get();
  console.log(`  Firestore archetype_profiles: ${profilesSnap.size}`);

  console.log(`\n(scaffold only — B3-B5 will implement analysis + write to ${out})`);
}

function parseArgs(): Args {
  const args = process.argv.slice(2);
  const since = Number(args.find((a) => a.startsWith("--since="))?.slice(8) ?? 90);
  const today = new Date().toISOString().slice(0, 10);
  const defaultOut = join(process.cwd(), "docs", "analysis", `${today}-meta-katas.md`);
  const out = args.find((a) => a.startsWith("--out="))?.slice(6) ?? defaultOut;
  return { out, since };
}

main().catch((err: unknown) => {
  console.error("Fatal:", err);
  process.exit(1);
});
