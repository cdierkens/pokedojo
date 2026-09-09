/* eslint-disable @typescript-eslint/consistent-type-assertions, @typescript-eslint/no-explicit-any -- Firestore SDK mocks require type assertions */
import { Effect } from 'effect';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ScopedDb } from '../scoped-db.js';

import { makeDojoQueries } from './dojo-firestore.js';

const mockGet = vi.fn();
const mockWhereGet = vi.fn();
const mockChainable: any = {
  get: mockWhereGet,
  limit: vi.fn().mockReturnValue({ get: mockWhereGet }),
  orderBy: vi.fn().mockReturnThis(),
  where: vi.fn().mockReturnThis(),
};
const mockWhere = vi.fn().mockReturnValue(mockChainable);

const mockScopedDb: ScopedDb = {
  db: {} as any,
  environment: 'dev',
  scopedCollection: () => ({
    doc: () => ({ get: mockGet }),
    where: mockWhere,
  }) as any,
};

const queries = makeDojoQueries(mockScopedDb);

const validBelt = {
  description: 'The first belt',
  kataRefs: ['kata-1'],
  name: 'White Belt',
  order: 1,
  requiredGraduations: 3,
  slug: 'white',
};

const validKata = {
  beltSlug: 'white',
  content: { question: 'What?' },
  format: 'quiz',
  order: 1,
  passingScore: 80,
  questionsPerAttempt: 5,
  slug: 'first-kata',
  technique: 'rules',
  title: 'First Kata',
};

describe('DojoQueries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads a belt by slug', async () => {
    mockWhereGet.mockResolvedValue({ docs: [{ data: () => validBelt, id: 'white' }], empty: false });

    const result = await Effect.runPromise(queries.loadBelt('white'));
    expect(result.slug).toBe('white');
  });

  it('fails with BeltNotFoundError when slug not found', async () => {
    mockWhereGet.mockResolvedValue({ docs: [], empty: true });

    const exit = await Effect.runPromiseExit(queries.loadBelt('missing'));
    expect(exit._tag).toBe('Failure');
    if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
    expect(exit.cause.error._tag).toBe('BeltNotFoundError');
  });

  it('fails with a typed FirestoreDecodeError for a malformed belt instead of throwing', async () => {
    mockWhereGet.mockResolvedValue({ docs: [{ data: () => ({ slug: 'white' }), id: 'white' }], empty: false });

    const exit = await Effect.runPromiseExit(queries.loadBelt('white'));
    expect(exit._tag).toBe('Failure');
    if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
    expect(exit.cause.error).toMatchObject({ _tag: 'FirestoreDecodeError', docId: 'white' });
  });

  it('loads all belts, dropping an undecodable one instead of throwing', async () => {
    mockWhereGet.mockResolvedValue({
      docs: [
        { data: () => validBelt, id: 'white' },
        { data: () => ({ slug: 'broken' }), id: 'broken' },
      ],
    });

    const result = await Effect.runPromise(queries.loadBelts());
    expect(result.map((b) => b.slug)).toEqual(['white']);
  });

  it('loads a kata by slug', async () => {
    mockWhereGet.mockResolvedValue({ docs: [{ data: () => validKata, id: 'first-kata' }], empty: false });

    const result = await Effect.runPromise(queries.loadKata('first-kata'));
    expect(result.slug).toBe('first-kata');
  });

  it('fails with KataNotFoundError when slug not found', async () => {
    mockWhereGet.mockResolvedValue({ docs: [], empty: true });

    const exit = await Effect.runPromiseExit(queries.loadKata('missing'));
    expect(exit._tag).toBe('Failure');
    if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
    expect(exit.cause.error._tag).toBe('KataNotFoundError');
  });

  it('fails with a typed FirestoreDecodeError for a malformed kata instead of throwing', async () => {
    mockWhereGet.mockResolvedValue({ docs: [{ data: () => ({ slug: 'first-kata' }), id: 'first-kata' }], empty: false });

    const exit = await Effect.runPromiseExit(queries.loadKata('first-kata'));
    expect(exit._tag).toBe('Failure');
    if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
    expect(exit.cause.error).toMatchObject({ _tag: 'FirestoreDecodeError', docId: 'first-kata' });
  });

  it('loads katas for a belt, dropping an undecodable one instead of throwing', async () => {
    mockWhereGet.mockResolvedValue({
      docs: [
        { data: () => validKata, id: 'first-kata' },
        { data: () => ({ slug: 'broken' }), id: 'broken' },
      ],
    });

    const result = await Effect.runPromise(queries.loadKatasByBelt('white'));
    expect(result.map((k) => k.slug)).toEqual(['first-kata']);
  });

  it('loads progress for a session and belt', async () => {
    mockGet.mockResolvedValue({
      data: () => ({
        beltEarned: false,
        graduatedKatas: [],
        gymLeaderAttempts: 0,
        gymLeaderPassed: false,
        highestUnlocked: 1,
      }),
      exists: true,
    });

    const result = await Effect.runPromise(queries.loadProgress('session-1', 'white'));
    expect(result).not.toBeNull();
    expect(result?.highestUnlocked).toBe(1);
  });

  it('returns null when progress not found', async () => {
    mockGet.mockResolvedValue({ exists: false });

    const result = await Effect.runPromise(queries.loadProgress('session-1', 'white'));
    expect(result).toBeNull();
  });

  it('drops an undecodable progress document, returning null instead of throwing', async () => {
    mockGet.mockResolvedValue({ data: () => ({ beltEarned: 'not-a-boolean' }), exists: true });

    const result = await Effect.runPromise(queries.loadProgress('session-1', 'white'));
    expect(result).toBeNull();
  });
});
