/**
 * Seed script for Decision Trainer scenarios.
 * Run: pnpm tsx apps/web/app/content/scenarios/seed.ts
 *
 * Writes scenario definitions to Firestore.
 * For v1, scenario data is hardcoded in the route loader.
 */

import { db } from '@pokedojo/db';

const scenarios = [
  {
    gymSlug: 'card-chain',
    slug: 'opening-hand-analysis',
    order: 1,
    definition: {
      id: 'opening-hand-analysis',
      gymSlug: 'card-chain',
      title: 'Opening Hand Analysis',
      description: 'Learn the optimal opening sequence.',
      steps: [],
    },
    version: 1,
    createdAt: new Date(),
  },
  {
    gymSlug: 'card-chain',
    slug: 'mid-turn-chain',
    order: 2,
    definition: { id: 'mid-turn-chain', gymSlug: 'card-chain', title: 'Mid-Turn Chain', description: 'TBD', steps: [] },
    version: 1,
    createdAt: new Date(),
  },
  {
    gymSlug: 'card-chain',
    slug: 'recovery-chain',
    order: 3,
    definition: { id: 'recovery-chain', gymSlug: 'card-chain', title: 'Recovery Chain', description: 'TBD', steps: [] },
    version: 1,
    createdAt: new Date(),
  },
];

async function seed() {
  console.log('Seeding scenarios to Firestore...');
  console.log(`  ${scenarios.length} scenarios to seed`);

  for (const scenario of scenarios) {
    const { slug, ...data } = scenario;
    await db.collection('scenarios').doc(slug).set(data);
    console.log(`  ✓ ${slug}`);
  }

  console.log('Done.');
}

seed().catch(console.error);
