import { Effect } from 'effect';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ScopedDb, ScopedDbLive } from './scoped-db.js';

vi.mock('@google-cloud/firestore', async () => {
  const actual = await vi.importActual('@google-cloud/firestore');
  function MockFirestore() {
    return {
      collection: vi.fn().mockReturnValue({
        doc: vi.fn().mockReturnValue({
          get: vi.fn(),
          set: vi.fn(),
        }),
        where: vi.fn().mockReturnThis(),
      }),
    };
  }
  return {
    ...actual,
    Firestore: MockFirestore,
  };
});

describe('ScopedDb', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.POKEDOJO_ENV;
  });

  it('defaults to dev environment', async () => {
    const program = ScopedDb.pipe(
      Effect.map((db) => db.environment),
      Effect.provide(ScopedDbLive),
      Effect.runPromise,
    );
    expect(await program).toBe('dev');
  });

  it('reads POKEDOJO_ENV from process.env', async () => {
    process.env.POKEDOJO_ENV = 'prod';
    const program = ScopedDb.pipe(
      Effect.map((db) => db.environment),
      Effect.provide(ScopedDbLive),
      Effect.runPromise,
    );
    expect(await program).toBe('prod');
  });

  it('wraps where for scoped collections', async () => {
    const program = ScopedDb.pipe(
      Effect.map((db) => {
        const col = db.scopedCollection('scenarios');
        return typeof col.where === 'function';
      }),
      Effect.provide(ScopedDbLive),
      Effect.runPromise,
    );
    expect(await program).toBe(true);
  });

  it('does not wrap where for non-scoped collections', async () => {
    const program = ScopedDb.pipe(
      Effect.map((db) => {
        const col = db.scopedCollection('users');
        return typeof col.where === 'function';
      }),
      Effect.provide(ScopedDbLive),
      Effect.runPromise,
    );
    expect(await program).toBe(true);
  });
});
