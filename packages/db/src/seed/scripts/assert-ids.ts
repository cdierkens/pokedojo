import { Effect, Logger, LogLevel } from 'effect';

import { registry } from '../index.js';
import { assertAllIds } from '../types.js';

const program = Effect.gen(function* () {
  const missing = assertAllIds(registry);

  if (missing.length > 0) {
    yield* Effect.logError(`${missing.length} seed entries missing IDs:`);
    for (const entry of missing) {
      yield* Effect.logError(`  - ${entry}`);
    }
    return yield* Effect.fail(new Error('Missing seed entry IDs'));
  }

  yield* Effect.logInfo(`All ${registry.length} seed entries have IDs.`);
}).pipe(
  Effect.as(0),
  Effect.catchAll(() => Effect.succeed(1)),
  Effect.provide(Logger.pretty),
  Logger.withMinimumLogLevel(LogLevel.Info),
);

process.exitCode = await Effect.runPromise(program);
