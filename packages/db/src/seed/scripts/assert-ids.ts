import { registry } from '../index.js';
import { assertAllIds } from '../types.js';

function main() {
  const missing = assertAllIds(registry);

  if (missing.length > 0) {
    console.error(`ERROR: ${missing.length} seed entries missing IDs:`);
    for (const m of missing) {
      console.error(`  - ${m}`);
    }
    process.exit(1);
  }

  console.log(`All ${registry.length} seed entries have IDs.`);
}

main();
