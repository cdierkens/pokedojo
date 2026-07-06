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
console.log(`Current: ${data.source} | ${data.status} | started: ${data.startedAt?.toDate?.()}`);

const update: Record<string, unknown> = {
  completedAt: new Date(),
  error: "Manually cleared — stuck run (work units exhausted retries without completion)",
  status: "failed",
};
// Promote discovery metadata → watermark so the next run doesn't re-discover
// everything. Sources that populate ctx.run.metadata during discover() (e.g.
// tcgdex-card-source) will have watermark-shaped data here.
if (data.metadata != null && typeof data.metadata === "object") {
  update.watermark = data.metadata;
  console.log(`Promoting metadata → watermark (${Object.keys(data.metadata).join(", ")})`);
}

await ref.update(update);
console.log(`✅ Marked ${runId} as failed`);
