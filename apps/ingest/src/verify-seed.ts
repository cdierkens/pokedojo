import { getDb } from '@pokedojo/db';
import { SCENARIOS_COLLECTION } from '@pokedojo/db';

async function verifySeed() {
  const db = getDb();
  const snapshot = await db.collection(SCENARIOS_COLLECTION).get();
  
  if (snapshot.empty) {
    console.error('ERROR: No scenarios found in Firestore');
    process.exit(1);
  }
  
  console.log(`Found ${snapshot.size} scenarios:`);
  snapshot.docs.forEach(doc => {
    console.log(`  - ${doc.id}`);
  });
}

verifySeed().catch(err => {
  console.error('Verification failed:', err);
  process.exit(1);
});
