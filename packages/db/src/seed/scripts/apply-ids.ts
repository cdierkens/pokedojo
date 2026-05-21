import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { registry } from '../index.js';
import { generateId } from '../types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const seedDir = join(__dirname, '..');

function findEntryFile(dataId: string, collection: string): null | string {
  const collectionDir = join(seedDir, collection);
  if (!existsSync(collectionDir)) return null;

  const files = readdirSync(collectionDir).filter((f) => f.endsWith('.ts') && f !== 'index.ts');
  for (const file of files) {
    const filePath = join(collectionDir, file);
    const content = readFileSync(filePath, 'utf-8');
    if (content.includes(`'${dataId}'`) || content.includes(`"${dataId}"`)) {
      return filePath;
    }
  }
  return null;
}

function main() {
  let applied = 0;

  for (const entry of registry) {
    if (entry.id) continue;

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Seed registry uses generic unknown
    const dataId = (entry.data as Record<string, unknown>).id as string | undefined;
    if (!dataId) {
      console.warn(`WARNING: Entry in ${entry.collection} has no data.id`);
      continue;
    }

    const file = findEntryFile(dataId, entry.collection);
    if (!file) {
      console.warn(`WARNING: Could not find source file for ${dataId}`);
      continue;
    }

    const content = readFileSync(file, 'utf-8');
    const generatedId = generateId(entry.collection);
    const updated = content.replace(/(id:\s*)(?:''|""|undefined)/, `$1'${generatedId}'`);

    if (updated === content) {
      console.warn(`WARNING: Could not find empty id field in ${file}`);
      continue;
    }

    writeFileSync(file, updated, 'utf-8');
    entry.id = generatedId;
    applied++;
    console.log(`  Applied ${generatedId} to ${file}`);
  }

  if (applied === 0) {
    console.log('All entries already have IDs.');
    return;
  }

  console.log(`Applied IDs to ${applied} entries.`);
}

main();
