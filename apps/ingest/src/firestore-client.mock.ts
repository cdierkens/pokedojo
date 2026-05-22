/**
 * In-memory Firestore mock for testing ingest services.
 *
 * Tracks all writes (set, batch.set) so tests can assert what was persisted
 * without needing a real Firestore instance.
 */
import type { Firestore } from "@google-cloud/firestore";

import { Layer } from "effect";

import { FirestoreClient } from "./firestore-client.js";

export interface MockDoc {
  readonly collection: string;
  readonly data: Record<string, unknown>;
  readonly id: string;
  readonly options?: Record<string, unknown>;
}

export interface MockFirestore {
  readonly commits: MockDoc[];
  readonly db: Firestore;
  readonly sets: MockDoc[];
}

/**
 * Creates a fresh mock Firestore instance for each test.
 * Call this in beforeEach() and use the returned `layer` + `store`.
 */
export function createMockFirestore(): MockFirestore {
  const sets: MockDoc[] = [];
  const commits: MockDoc[] = [];

  const mockBatch = () => {
    const pending: MockDoc[] = [];
    return {
      commit: () => {
        commits.push(...pending);
        return Promise.resolve();
      },
      set: (ref: { id: string; parent: { id: string } }, data: Record<string, unknown>, options?: Record<string, unknown>) => {
        pending.push({ collection: ref.parent.id, data, id: ref.id, options });
      },
    };
  };

  const mockCollection = (name: string) => ({
    doc: (id: string) => ({
      get: () => Promise.resolve({ exists: false }),
      id,
      parent: { id: name },
      set: (data: Record<string, unknown>, options?: Record<string, unknown>) => {
        sets.push({ collection: name, data, id, options });
        return Promise.resolve();
      },
    }),
  });

  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Firestore mock requires partial implementation
  const db = {
    batch: mockBatch,
    collection: mockCollection,
  } as unknown as Firestore;

  return { commits, db, sets };
}

/**
 * Creates a test Layer from a MockFirestore instance.
 */
export function mockFirestoreLayer(mock: MockFirestore) {
  return Layer.succeed(FirestoreClient, FirestoreClient.of({ db: mock.db }));
}
