import { Effect, Logger, LogLevel } from 'effect';

import { generateId, PREFIX_MAP } from '../types.js';

const collection = process.argv[2];
const availableCollections = Object.keys(PREFIX_MAP).join(', ');

const program = Effect.gen(function* () {
  if (!collection) {
    yield* Effect.logError('Usage: pnpm --filter @pokedojo/db seed:generate-id <collection>');
    yield* Effect.logError(`Available: ${availableCollections}`);
    return yield* Effect.fail(new Error('Missing collection argument'));
  }

  if (!(collection in PREFIX_MAP)) {
    yield* Effect.logError(`Invalid collection: ${collection}`);
    yield* Effect.logError(`Available: ${availableCollections}`);
    return yield* Effect.fail(new Error(`Invalid collection: ${collection}`));
  }

  yield* Effect.logInfo(generateId(collection));
}).pipe(
  Effect.as(0),
  Effect.catchAll(() => Effect.succeed(1)),
  Effect.provide(Logger.pretty),
  Logger.withMinimumLogLevel(LogLevel.Info),
);

process.exitCode = await Effect.runPromise(program);
