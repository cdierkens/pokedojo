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

await ref.update({
  completedAt: new Date(),
  error: "Manually cleared — stuck run (work units exhausted retries without completion)",
  status: "failed",
});
console.log(`✅ Marked ${runId} as failed`);
