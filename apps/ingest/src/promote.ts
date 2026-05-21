import { Command } from 'commander';
import { getDb, COLLECTION_SCOPES } from '@pokedojo/db';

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
  console.error('ERROR: No collections specified');
  process.exit(1);
}

const db = getDb();

async function promoteCollection(collection: string, force: boolean, dryRun: boolean) {
  console.log(`\nPromoting ${collection}...`);

  const devSnapshot = await db.collection(collection).where('environment', '==', 'dev').get();

  if (devSnapshot.empty) {
    console.log(`  No dev docs found in ${collection}`);
    return;
  }

  console.log(`  Found ${devSnapshot.size} dev docs`);

  const prodRefs = devSnapshot.docs.map(doc => db.collection(collection).doc(doc.id));
  const prodDocs = await db.getAll(...prodRefs);

  let created = 0;
  let overwritten = 0;
  let skipped = 0;

  for (let i = 0; i < devSnapshot.docs.length; i++) {
    const devDoc = devSnapshot.docs[i];
    const prodDoc = prodDocs[i];

    if (!prodDoc) {
      console.error(`  ERROR: Failed to fetch prod doc for ${devDoc.id}`);
      skipped++;
      continue;
    }

    if (prodDoc.exists && !force) {
      skipped++;
      continue;
    }

    if (dryRun) {
      console.log(`  [DRY RUN] Would ${prodDoc.exists ? 'overwrite' : 'create'} ${devDoc.id}`);
      if (prodDoc.exists) overwritten++;
      else created++;
      continue;
    }

    try {
      const data = { ...devDoc.data(), environment: 'prod' };
      await prodDoc.ref.set(data, { merge: true });

      if (prodDoc.exists) {
        overwritten++;
      } else {
        created++;
      }
    } catch (err) {
      console.error(`  ERROR: Failed to promote ${devDoc.id}: ${err}`);
      skipped++;
    }
  }

  console.log(`  ${collection}: ${created} created, ${overwritten} overwritten, ${skipped} skipped`);
}

async function main() {
  const force = options.force;
  const dryRun = options.dryRun;

  for (const collection of collections) {
    if (!COLLECTION_SCOPES[collection] || COLLECTION_SCOPES[collection] !== 'scoped') {
      console.error(`ERROR: ${collection} is not a scoped collection`);
      process.exit(1);
    }
  }

  if (dryRun) {
    console.log('[DRY RUN] No changes will be made');
  }

  for (const collection of collections) {
    await promoteCollection(collection, force, dryRun);
  }

  console.log('\nPromotion complete');
}

main().catch((err) => {
  console.error('Promotion failed:', err);
  process.exit(1);
});
