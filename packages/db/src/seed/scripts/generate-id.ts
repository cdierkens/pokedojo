import { generateId, PREFIX_MAP } from '../types.js';

const collection = process.argv[2];

if (!collection) {
  console.error('Usage: pnpm --filter @pokedojo/db seed:generate-id <collection>');
  console.error(`Available: ${Object.keys(PREFIX_MAP).join(', ')}`);
  process.exit(1);
}

if (!(collection in PREFIX_MAP)) {
  console.error(`Invalid collection: ${collection}`);
  console.error(`Available: ${Object.keys(PREFIX_MAP).join(', ')}`);
  process.exit(1);
}

console.log(generateId(collection));
