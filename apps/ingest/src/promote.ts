import { COLLECTION_SCOPES, getDb } from '@pokedojo/db';
import { Command } from 'commander';

const program = new Command();

program
  .name('promote')
  .description('Promote scoped data from dev to prod')
  .requiredOption('--collections <collections>', 'Comma-separated list of collections to promote')
  .option('--force', 'Overwrite existing prod docs', false)
  .option('--dry-run', 'Preview what would be promoted without making changes', false)
  .parse(process.argv);

const options = program.opts();
const collections = options.collections.split(',').map((c: string) => c.trim());

if (collections.length === 0 || (collections.length === 1 && collections[0] === '')) {
  process.stderr.write('ERROR: No collections specified\n');
  process.exit(1);
}

const db = getDb();

const writeStdout = (line = ""): void => {
  process.stdout.write(`${line}\n`);
};

async function main() {
  const force = options.force;
  const dryRun = options.dryRun;

  for (const collection of collections) {
    if (!COLLECTION_SCOPES[collection] || COLLECTION_SCOPES[collection] !== 'scoped') {
      process.stderr.write(`ERROR: ${collection} is not a scoped collection\n`);
      process.exit(1);
    }
  }

  if (dryRun) {
    writeStdout('[DRY RUN] No changes will be made');
  }

  for (const collection of collections) {
    await promoteCollection(collection, force, dryRun);
  }

  writeStdout('\nPromotion complete');
}

async function promoteCollection(collection: string, force: boolean, dryRun: boolean) {
  writeStdout(`\nPromoting ${collection}...`);

  const devSnapshot = await db.collection(collection).where('environment', '==', 'dev').get();

  if (devSnapshot.empty) {
    writeStdout(`  No dev docs found in ${collection}`);
    return;
  }

  writeStdout(`  Found ${devSnapshot.size} dev docs`);

  const prodRefs = devSnapshot.docs.map(doc => db.collection(collection).doc(doc.id));
  const prodDocs = await db.getAll(...prodRefs);

  let created = 0;
  let overwritten = 0;
  let skipped = 0;

  for (let i = 0; i < devSnapshot.docs.length; i++) {
    const devDoc = devSnapshot.docs[i];
    const prodDoc = prodDocs[i];

    if (!prodDoc) {
      process.stderr.write(`  ERROR: Failed to fetch prod doc for ${devDoc.id}\n`);
      skipped++;
      continue;
    }

    if (prodDoc.exists && !force) {
      skipped++;
      continue;
    }

    if (dryRun) {
      writeStdout(`  [DRY RUN] Would ${prodDoc.exists ? 'overwrite' : 'create'} ${devDoc.id}`);
      if (prodDoc.exists) overwritten++;
      else created++;
      continue;
    }

    const promoted = await prodDoc.ref
      .set({ ...devDoc.data(), environment: 'prod' }, { merge: true })
      .then(() => true)
      .catch((err) => {
        process.stderr.write(`  ERROR: Failed to promote ${devDoc.id}: ${String(err)}\n`);
        return false;
      });

    if (!promoted) {
      skipped++;
      continue;
    }

    if (prodDoc.exists) {
      overwritten++;
    } else {
      created++;
    }
  }

  writeStdout(`  ${collection}: ${created} created, ${overwritten} overwritten, ${skipped} skipped`);
}

main().catch((err) => {
  process.stderr.write(`Promotion failed: ${String(err)}\n`);
  process.exit(1);
});
