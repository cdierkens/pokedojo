import { generateId } from '../types.js';
import { scenarios } from '../scenarios/index.js';

function main() {
  const entries = Object.values(scenarios);
  let applied = 0;

  for (const entry of entries) {
    if (!entry.id) {
      (entry as { id?: string }).id = generateId('scenarios');
      applied++;
    }
  }

  if (applied === 0) {
    console.log('All entries already have IDs.');
    return;
  }

  console.log(`Applied IDs to ${applied} entries.`);
  console.log('Note: IDs are applied in-memory. To persist them to source files, run the file-writer variant.');
}

main();
