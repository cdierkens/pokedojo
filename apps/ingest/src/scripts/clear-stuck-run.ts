/* eslint-disable no-console */
import { getDb } from "@pokedojo/db";

const runId = process.argv[2];
if (!runId) {
  console.error("Usage: npx tsx src/scripts/clear-stuck-run.ts <runId>");
  process.exit(1);
}

const db = getDb();
const ref = db.collection("ingest_runs").doc(runId);
const doc = await ref.get();

if (!doc.exists) {
  console.error(`Run ${runId} not found`);
  process.exit(1);
}

const data = doc.data()!;
const failed = Number(data.itemsFailed ?? 0);
const processed = Number(data.itemsProcessed ?? 0);
const total = Number(data.totalDispatched ?? 0);
console.log(
  `Current: ${data.source} | ${data.status} | started: ${data.startedAt?.toDate?.()} | processed: ${processed} | failed: ${failed} | total: ${total}`
);

// A run whose work units all reached a terminal state is *complete*, not
// failed. Only mark failed when units are genuinely unfinished.
const allUnitsTerminal = total > 0 && processed + failed >= total;
const status = allUnitsTerminal ? (failed > 0 ? "completed_with_errors" : "completed") : "failed";

const update: Record<string, unknown> = {
  completedAt: new Date(),
  error: allUnitsTerminal
    ? "Manually completed — work units exhausted retries and the sweeper's completion write failed (index-entry limit). Completed manually."
    : "Manually cleared — stuck run (work units exhausted retries without completion)",
  status,
};
// Promote discovery metadata → watermark so the next run doesn't re-discover
// everything. Sources that populate ctx.run.metadata during discover() (e.g.
// tcgdex-card-source) will have watermark-shaped data here. Array-valued
// fields (e.g. `discoveredIds` with ~10k entries) are excluded: re-persisting
// them under a new `watermark` field blows past Firestore's 40k
// index-entry-per-document limit and fails the write.
if (data.metadata != null && typeof data.metadata === "object") {
  const promoted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data.metadata)) {
    if (!Array.isArray(value)) promoted[key] = value;
  }
  if (Object.keys(promoted).length > 0) {
    update.watermark = promoted;
    console.log(`Promoting metadata → watermark (${Object.keys(promoted).join(", ")})`);
  } else {
    console.log("Metadata contained only array fields — skipping watermark promotion");
  }
}

await ref.update(update);
console.log(`✅ Marked ${runId} as ${status}`);