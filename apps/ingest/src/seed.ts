import { Effect } from 'effect';
import { registry } from '@pokedojo/db/seed';
import { assertAllIds } from '@pokedojo/db/seed/types';
import { ScopedDb, ScopedDbLive } from '@pokedojo/db/scoped-db';
import { isScoped } from '@pokedojo/db/collections';

function seedEntry(scopedDb: ScopedDb, entry: { id: string; collection: string; data: Record<string, unknown> }) {
  const docRef = scopedDb.scopedCollection(entry.collection).doc(entry.id);

  return Effect.tryPromise({
    try: async () => {
      const doc = await docRef.get();
      if (doc.exists) {
        return 'skipped' as const;
      }
      const data = isScoped(entry.collection)
        ? { ...entry.data, _seededAt: new Date(), environment: scopedDb.environment }
        : { ...entry.data, _seededAt: new Date() };
      await docRef.set(data);
      return 'created' as const;
    },
    catch: (error) => new Error(`Failed to seed ${entry.id}: ${error}`),
  });
}

const program = Effect.gen(function* () {
  const scopedDb = yield* ScopedDb;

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
    .map((e) => ({ id: e.id, collection: e.collection, data: e.data as Record<string, unknown> }));

  const results = yield* Effect.all(entries.map((e) => seedEntry(scopedDb, e)), { concurrency: 5 });

  const created = results.filter((r) => r === 'created').length;
  const skipped = results.filter((r) => r === 'skipped').length;

  yield* Effect.logInfo(`Seed complete (${scopedDb.environment}): ${created} created, ${skipped} skipped`);
});

Effect.runPromise(program.pipe(Effect.provide(ScopedDbLive))).catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
