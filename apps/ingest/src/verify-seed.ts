import { getDb } from '@pokedojo/db';
import { SCENARIOS_COLLECTION } from '@pokedojo/db';

const writeStdout = (line = ""): void => {
  process.stdout.write(`${line}\n`);
};

async function verifySeed() {
  const db = getDb();
  const snapshot = await db.collection(SCENARIOS_COLLECTION).get();

  if (snapshot.empty) {
    process.stderr.write("ERROR: No scenarios found in Firestore\n");
    process.exit(1);
  }

  writeStdout(`Found ${snapshot.size} scenarios:`);
  snapshot.docs.forEach((doc) => {
    writeStdout(`  - ${doc.id}`);
  });
}

verifySeed().catch((err) => {
  process.stderr.write(`Verification failed: ${String(err)}\n`);
  process.exit(1);
});
