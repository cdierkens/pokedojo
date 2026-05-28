/**
 * CLI command: approve-scenarios
 *
 * Interactively review draft scenarios and approve/reject them.
 * Reads from Firestore `scenarios` collection where status == "draft".
 */
/* eslint-disable no-console -- CLI command uses stdout for user interaction */
import { Firestore } from "@google-cloud/firestore";
import * as readline from "node:readline/promises";

const COLLECTION = "scenarios";

export async function approveScenarios(): Promise<void> {
  const db = new Firestore({
    databaseId: process.env.FIRESTORE_DATABASE_ID ?? "(default)",
    projectId: process.env.GOOGLE_CLOUD_PROJECT ?? "pokemon-496719",
  });

  const snapshot = await db.collection(COLLECTION)
    .where("status", "==", "draft")
    .orderBy("createdAt", "desc")
    .get();

  if (snapshot.empty) {
    console.log("No draft scenarios found.");
    return;
  }

  console.log(`\nFound ${snapshot.size} draft scenario(s):\n`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  for (const doc of snapshot.docs) {
    const data = doc.data();
    const title = typeof data.title === "string" ? data.title : doc.id;
    const match =
      data.sourceMatch && typeof data.sourceMatch === "object"
        ? `${String(data.sourceMatch.playerA)} vs ${String(data.sourceMatch.playerB)} (${String(data.sourceMatch.eventName)})`
        : "Unknown match";
    const difficulty = typeof data.difficulty === "string" ? data.difficulty : "?";

    console.log(`─────────────────────────────────────────`);
    console.log(`  ID:         ${doc.id}`);
    console.log(`  Title:      ${title}`);
    console.log(`  Match:      ${match}`);
    console.log(`  Difficulty: ${difficulty}`);
    console.log(`  Turn:       ${typeof data.turnNumber === "number" ? data.turnNumber : "?"}`);
    console.log(`  Created:    ${typeof data.createdAt === "string" ? data.createdAt : "?"}`);

    const answer = await rl.question("\n  [a]pprove / [r]eject / [s]kip? ");
    const choice = answer.trim().toLowerCase();

    if (choice === "a" || choice === "approve") {
      await doc.ref.update({ approvedAt: new Date().toISOString(), status: "approved" });
      console.log("  ✓ Approved\n");
    } else if (choice === "r" || choice === "reject") {
      await doc.ref.update({ rejectedAt: new Date().toISOString(), status: "rejected" });
      console.log("  ✗ Rejected\n");
    } else {
      console.log("  – Skipped\n");
    }
  }

  rl.close();
  console.log("Done.");
}
