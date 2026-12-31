import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';

import type {
  ReleaseNotesDb,
  ReleaseNotesDocRef,
  ReleaseNotesTransaction,
} from './release-notes-firestore.js';

import { makeReleaseNotesQueries } from './release-notes-firestore.js';
import {
  ReleaseNoteAlreadyPublishedError,
  ReleaseNoteNotFoundError,
  ReleaseNotePublishConflictError,
} from './release-notes.js';

const MOCK_NOTE_DATA = {
  generatedAt: '2026-12-29T05:00:00.000Z',
  notes: ['Deck Builder now saves drafts automatically.'],
  range: { from: 'v0.19.2', to: 'v0.19.3' },
  status: 'draft',
};

interface MockControls {
  readonly beforeTransaction?: (notes: MockNoteDoc[]) => void;
}

interface MockNoteDoc {
  readonly data: Record<string, unknown>;
  readonly id: string;
}

// ---------------------------------------------------------------------------
// Mock Firestore
// ---------------------------------------------------------------------------

function makeMockDb(notes: MockNoteDoc[], controls: MockControls = {}) {
  const sets: { data: Record<string, unknown>; id: string }[] = [];
  const updates: { data: Record<string, unknown>; id: string }[] = [];
  const transactionSets: Record<string, unknown>[] = [];
  const transactionUpdates: Record<string, unknown>[] = [];

  const find = (id: string) => notes.find((note) => note.id === id);

  const makeRef = (id: string): ReleaseNotesDocRef => ({
    get: async () => {
      const found = find(id);
      return { data: () => found?.data, exists: found !== undefined, id };
    },
    set: async (data) => {
      sets.push({ data, id });
      const found = find(id);
      if (found === undefined) {
        notes.push({ data: { ...data }, id });
      } else {
        Object.assign(found.data, data);
      }
    },
    update: async (data) => {
      const found = find(id);
      if (found === undefined) return Promise.reject(new Error(`Missing note ${id}`));
      updates.push({ data, id });
      Object.assign(found.data, data);
    },
  });

  const db: ReleaseNotesDb = {
    collection: () => ({
      doc: (id) => makeRef(id),
      orderBy: () => ({
        limit: () => ({
          get: async () => ({
            docs: notes.map((note) => ({ data: () => note.data, id: note.id })),
          }),
        }),
      }),
    }),
    runTransaction: async <T>(fn: (tx: ReleaseNotesTransaction) => Promise<T>): Promise<T> => {
      controls.beforeTransaction?.(notes);
      const tx: ReleaseNotesTransaction = {
        get: (ref) => ref.get(),
        set: (ref, data) => {
          transactionSets.push(data);
          return ref.set(data);
        },
        update: (ref, data) => {
          transactionUpdates.push(data);
          return ref.update(data);
        },
      };
      return fn(tx);
    },
  };

  return { db, notes, sets, transactionSets, transactionUpdates, updates };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ReleaseNotesQueries', () => {
  describe('getNote', () => {
    it('returns the decoded doc with id from doc.id', async () => {
      const { db } = makeMockDb([{ data: MOCK_NOTE_DATA, id: 'v0.19.3' }]);
      const queries = makeReleaseNotesQueries(db);

      const result = await Effect.runPromise(queries.getNote('v0.19.3'));

      expect(result).toEqual({ ...MOCK_NOTE_DATA, id: 'v0.19.3' });
    });

    it('fails with ReleaseNoteNotFoundError for a missing doc', async () => {
      const { db } = makeMockDb([]);
      const queries = makeReleaseNotesQueries(db);

      const exit = await Effect.runPromiseExit(queries.getNote('v0.19.3'));

      expect(exit._tag).toBe('Failure');
      if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
      expect(exit.cause.error).toBeInstanceOf(ReleaseNoteNotFoundError);
      expect(exit.cause.error).toMatchObject({ _tag: 'ReleaseNoteNotFoundError', tag: 'v0.19.3' });
    });
  });

  describe('listNotes', () => {
    it('returns decoded docs in order and drops malformed docs', async () => {
      const { db } = makeMockDb([
        { data: MOCK_NOTE_DATA, id: 'v0.19.3' },
        { data: { ...MOCK_NOTE_DATA, notes: 'nope' }, id: 'v0.19.4' },
        {
          data: { ...MOCK_NOTE_DATA, generatedAt: '2026-12-28T05:00:00.000Z' },
          id: 'v0.19.2',
        },
      ]);
      const queries = makeReleaseNotesQueries(db);

      const result = await Effect.runPromise(queries.listNotes());

      expect(result.map((note) => note.id)).toEqual(['v0.19.3', 'v0.19.2']);
      expect(result[0]?.notes).toEqual(MOCK_NOTE_DATA.notes);
    });
  });

  describe('saveDraft', () => {
    it('writes a new draft with status draft and no publishedAt', async () => {
      const { db, transactionSets } = makeMockDb([]);
      const queries = makeReleaseNotesQueries(db);

      await Effect.runPromise(
        queries.saveDraft({
          ...MOCK_NOTE_DATA,
          id: 'v0.19.3',
          notes: [...MOCK_NOTE_DATA.notes],
          status: 'draft',
        }),
      );

      expect(transactionSets).toEqual([
        {
          generatedAt: MOCK_NOTE_DATA.generatedAt,
          id: 'v0.19.3',
          notes: MOCK_NOTE_DATA.notes,
          range: MOCK_NOTE_DATA.range,
          status: 'draft',
        },
      ]);
      expect(transactionSets[0]).not.toHaveProperty('publishedAt');
    });

    it('overwrites an existing draft', async () => {
      const { db, notes, transactionSets } = makeMockDb([
        { data: { ...MOCK_NOTE_DATA, notes: ['Old note.'] }, id: 'v0.19.3' },
      ]);
      const queries = makeReleaseNotesQueries(db);

      await Effect.runPromise(
        queries.saveDraft({
          ...MOCK_NOTE_DATA,
          id: 'v0.19.3',
          notes: ['New note.'],
          status: 'draft',
        }),
      );

      expect(transactionSets).toHaveLength(1);
      expect(notes[0]?.data.notes).toEqual(['New note.']);
      expect(notes[0]?.data.status).toBe('draft');
    });

    it('refuses to overwrite a published doc without writing', async () => {
      const { db, notes, transactionSets } = makeMockDb([
        {
          data: {
            ...MOCK_NOTE_DATA,
            publishedAt: '2026-12-30T05:00:00.000Z',
            status: 'published',
          },
          id: 'v0.19.3',
        },
      ]);
      const queries = makeReleaseNotesQueries(db);

      const exit = await Effect.runPromiseExit(
        queries.saveDraft({ ...MOCK_NOTE_DATA, id: 'v0.19.3', status: 'draft' }),
      );

      expect(exit._tag).toBe('Failure');
      if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
      expect(exit.cause.error).toBeInstanceOf(ReleaseNoteAlreadyPublishedError);
      expect(exit.cause.error).toMatchObject({
        _tag: 'ReleaseNoteAlreadyPublishedError',
        tag: 'v0.19.3',
      });
      expect(transactionSets).toHaveLength(0);
      expect(notes[0]?.data.status).toBe('published');
      expect(notes[0]?.data.publishedAt).toBe('2026-12-30T05:00:00.000Z');
    });

    it('fails and never calls transaction.set when the doc becomes published inside the transaction', async () => {
      const { db, transactionSets } = makeMockDb([{ data: { ...MOCK_NOTE_DATA }, id: 'v0.19.3' }], {
        beforeTransaction: (notes) => {
          const note = notes[0];
          if (note !== undefined) {
            note.data.status = 'published';
            note.data.publishedAt = '2026-12-30T05:00:00.000Z';
          }
        },
      });
      const queries = makeReleaseNotesQueries(db);

      const exit = await Effect.runPromiseExit(
        queries.saveDraft({ ...MOCK_NOTE_DATA, id: 'v0.19.3', status: 'draft' }),
      );

      expect(exit._tag).toBe('Failure');
      if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
      expect(exit.cause.error).toBeInstanceOf(ReleaseNoteAlreadyPublishedError);
      expect(transactionSets).toHaveLength(0);
    });
  });

  describe('publishNote', () => {
    it('sets status published and publishedAt', async () => {
      const { db, notes, transactionUpdates } = makeMockDb([
        { data: { ...MOCK_NOTE_DATA }, id: 'v0.19.3' },
      ]);
      const queries = makeReleaseNotesQueries(db);

      await Effect.runPromise(queries.publishNote('v0.19.3', '2026-12-30T05:00:00.000Z'));

      expect(transactionUpdates).toEqual([
        { publishedAt: '2026-12-30T05:00:00.000Z', status: 'published' },
      ]);
      expect(notes[0]?.data.status).toBe('published');
      expect(notes[0]?.data.publishedAt).toBe('2026-12-30T05:00:00.000Z');
    });

    it('fails with ReleaseNoteNotFoundError for a missing doc', async () => {
      const { db, transactionUpdates } = makeMockDb([]);
      const queries = makeReleaseNotesQueries(db);

      const exit = await Effect.runPromiseExit(
        queries.publishNote('v0.19.3', '2026-12-30T05:00:00.000Z'),
      );

      expect(exit._tag).toBe('Failure');
      if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
      expect(exit.cause.error).toBeInstanceOf(ReleaseNoteNotFoundError);
      expect(exit.cause.error).toMatchObject({ _tag: 'ReleaseNoteNotFoundError', tag: 'v0.19.3' });
      expect(transactionUpdates).toHaveLength(0);
    });

    it('fails with ReleaseNotePublishConflictError when already published', async () => {
      const { db, transactionUpdates } = makeMockDb([
        {
          data: {
            ...MOCK_NOTE_DATA,
            publishedAt: '2026-12-29T06:00:00.000Z',
            status: 'published',
          },
          id: 'v0.19.3',
        },
      ]);
      const queries = makeReleaseNotesQueries(db);

      const exit = await Effect.runPromiseExit(
        queries.publishNote('v0.19.3', '2026-12-30T05:00:00.000Z'),
      );

      expect(exit._tag).toBe('Failure');
      if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
      expect(exit.cause.error).toBeInstanceOf(ReleaseNotePublishConflictError);
      expect(exit.cause.error).toMatchObject({
        _tag: 'ReleaseNotePublishConflictError',
        message: 'Release note "v0.19.3" is already published.',
        tag: 'v0.19.3',
      });
      expect(transactionUpdates).toHaveLength(0);
    });
  });
});
