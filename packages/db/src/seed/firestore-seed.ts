import { getDb, SCENARIOS_COLLECTION } from '../firestore.js';
import type { DecisionScenario } from '@pokedojo/types';
import { computeScenarioHash, toSeedDocument } from './seed-runner.js';

interface FirestoreDoc {
  exists: boolean;
  data: () => Record<string, unknown> | undefined;
}

async function upsertScenario(
  slug: string,
  scenario: DecisionScenario,
  order: number,
): Promise<'created' | 'updated' | 'skipped'> {
  const db = getDb();
  const collection = db.collection(SCENARIOS_COLLECTION);
  const doc = await collection.doc(slug).get();

  const existingHash = doc.exists
    ? (doc.data() as Record<string, unknown> | undefined)?._hash
    : undefined;

  const newHash = computeScenarioHash(scenario);

  if (existingHash === newHash) {
    return 'skipped';
  }

  const seedDoc = toSeedDocument(slug, scenario, order);

  await collection.doc(slug).set(seedDoc);

  return doc.exists ? 'updated' : 'created';
}

export async function seedScenarios(
  scenarios: Record<string, DecisionScenario>,
): Promise<{ created: number; updated: number; skipped: number }> {
  const results = { created: 0, updated: 0, skipped: 0 };

  const entries = Object.entries(scenarios);

  for (const [slug, scenario] of entries) {
    const order = entries.findIndex(([s]) => s === slug);
    const result = await upsertScenario(slug, scenario, order);
    results[result]++;
  }

  return results;
}
