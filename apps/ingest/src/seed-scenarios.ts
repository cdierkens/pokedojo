import { scenarios } from '@pokedojo/db/seed/scenarios.js';
import { seedScenarios } from '@pokedojo/db/seed/firestore-seed.js';

async function main() {
  console.log(`Seeding ${Object.keys(scenarios).length} scenarios...`);

  const results = await seedScenarios(scenarios);

  console.log(
    `Seed complete: ${results.created} created, ${results.updated} updated, ${results.skipped} skipped`,
  );
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
