import { scenarios } from '../scenarios/index.js';

function main() {
  const entries = Object.values(scenarios);
  const missing: string[] = [];

  for (const entry of entries) {
    if (!entry.id) {
      missing.push(entry.title || 'unknown scenario');
    }
  }

  if (missing.length > 0) {
    console.error(`ERROR: ${missing.length} seed entries missing IDs:`);
    for (const m of missing) {
      console.error(`  - ${m}`);
    }
    process.exit(1);
  }

  console.log(`All ${entries.length} seed entries have IDs.`);
}

main();
