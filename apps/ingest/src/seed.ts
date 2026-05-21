import { makeScopedDb } from '@pokedojo/db/scoped-db';
import { registry } from '@pokedojo/db/seed';
import { assertAllIds } from '@pokedojo/db/seed/types';
import { Effect } from 'effect';

const force = process.argv.includes('--force');

function seedEntry(scopedDb: ReturnType<typeof makeScopedDb>, entry: { collection: string; data: Record<string, unknown>; id: string; }) {
  const docRef = scopedDb.scopedCollection(entry.collection).doc(entry.id);

  return Effect.tryPromise({
    catch: (error) => new Error(`Failed to seed ${entry.id}: ${error}`),
    try: async () => {
      if (force) {
        await docRef.set({ ...entry.data, _seededAt: new Date() });
        return 'created' as const;
      }
      const doc = await docRef.get();
      if (doc.exists) {
        return 'skipped' as const;
      }
      await docRef.set({ ...entry.data, _seededAt: new Date() });
      return 'created' as const;
    },
  });
}

const program = Effect.gen(function* () {
  const scopedDb = makeScopedDb();

  const missing = assertAllIds(registry);
  if (missing.length > 0) {
    yield* Effect.logError(`${missing.length} seed entries missing IDs`);
    for (const m of missing) {
      yield* Effect.logError(`  - ${m}`);
    }
    yield* Effect.logError('Run `pnpm --filter @pokedojo/db seed:apply-ids` first.');
    return yield* Effect.fail(new Error('Missing seed entry IDs'));
  }

  const entries = registry
    .filter((e): e is typeof e & { id: string } => !!e.id)
    .map((e) => ({ collection: e.collection, data: e.data as Record<string, unknown>, id: e.id })); // eslint-disable-line @typescript-eslint/consistent-type-assertions

  const results = yield* Effect.all(entries.map((e) => seedEntry(scopedDb, e)), { concurrency: 5 });

  const created = results.filter((r) => r === 'created').length;
  const skipped = results.filter((r) => r === 'skipped').length;

  yield* Effect.logInfo(`Seed complete (${scopedDb.environment}): ${created} created, ${skipped} skipped${force ? ' (forced)' : ''}`);
});

Effect.runPromise(program).catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
