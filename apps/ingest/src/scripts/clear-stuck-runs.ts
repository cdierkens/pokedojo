/* eslint-disable no-console */
import { getDb } from "@pokedojo/db";
const db = getDb();
async function main() {
  const runs = await db.collection("ingest_runs")
    .where("source", "==", "pipeline:decision-trainer")
    .where("status", "in", ["running", "completed"])
    .get();
  console.log(`Runs to clear: ${runs.size}`);
  for (const doc of runs.docs) {
    console.log(`  ${doc.id} (${doc.data().status})`);
    await doc.ref.update({ failedAt: new Date().toISOString(), status: "failed" });
  }
}
main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
