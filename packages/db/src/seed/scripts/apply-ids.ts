import { Effect, Logger, LogLevel } from 'effect';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { registry } from '../index.js';
import { generateId, getSeedDataId } from '../types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const seedDir = join(__dirname, '..');

function findEntryFile(dataId: string, collection: string): null | string {
  const collectionDir = join(seedDir, collection);
  if (!existsSync(collectionDir)) return null;

  const files = readdirSync(collectionDir).filter((file) => file.endsWith('.ts') && file !== 'index.ts');
  for (const file of files) {
    const filePath = join(collectionDir, file);
    const content = readFileSync(filePath, 'utf-8');
    if (content.includes(`'${dataId}'`) || content.includes(`"${dataId}"`)) {
      return filePath;
    }
  }
  return null;
}

const program = Effect.gen(function* () {
  let applied = 0;

  for (const entry of registry) {
    if (entry.id) {
      continue;
    }

    const dataId = getSeedDataId(entry.data);
    if (!dataId) {
      yield* Effect.logWarning(`Entry in ${entry.collection} has no data.id`);
      continue;
    }

    const file = findEntryFile(dataId, entry.collection);
    if (!file) {
      yield* Effect.logWarning(`Could not find source file for ${dataId}`);
      continue;
    }

    const content = readFileSync(file, 'utf-8');
    const generatedId = generateId(entry.collection);
    const updated = content.replace(/(id:\s*)(?:''|""|undefined)/, `$1'${generatedId}'`);

    if (updated === content) {
      yield* Effect.logWarning(`Could not find empty id field in ${file}`);
      continue;
    }

    writeFileSync(file, updated, 'utf-8');
    entry.id = generatedId;
    applied += 1;
    yield* Effect.logInfo(`Applied ${generatedId} to ${file}`);
  }

  if (applied === 0) {
    yield* Effect.logInfo('All entries already have IDs.');
    return;
  }

  yield* Effect.logInfo(`Applied IDs to ${applied} entries.`);
}).pipe(
  Effect.provide(Logger.pretty),
  Logger.withMinimumLogLevel(LogLevel.Info),
);

await Effect.runPromise(program);
