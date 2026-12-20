import { Effect } from 'effect';
import * as S from 'effect/Schema';
import { describe, expect, it } from 'vitest';

import { NewsletterEditionDocSchema } from '../newsletter-schema.js';
import { makeNewsletterQueries } from './newsletter-firestore.js';

// Exercises the schema shape directly (excess-property handling) rather than
// the app's Firestore-document read path — this is a schema-definition unit
// test, not a reader, so synchronous decode is appropriate here.
const decodeEditionDoc = S.decodeUnknownSync(NewsletterEditionDocSchema, { onExcessProperty: 'ignore' });

// ---------------------------------------------------------------------------
// Mock Firestore
// ---------------------------------------------------------------------------

const MOCK_EDITION = {
  createdAt: '2026-05-28T10:00:00Z',
  generatedAt: '2026-05-28T08:00:00Z',
  id: '2026-05-28',
  intro: 'This week in Pokémon TCG...',
  sections: [
    {
      category: 'tournament-results',
      emoji: '🏆',
      stories: [
        {
          blurb: 'Charizard dominated.',
          headline: 'Charizard Wins NAIC',
          sources: [{ label: 'PokéBeach', url: 'https://example.com' }],
        },
      ],
    },
  ],
  status: 'draft',
};

function makeMockDb(
  editions: Record<string, unknown>[],
  updates: { data: Record<string, unknown>; id: string }[] = [],
) {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Minimal Firestore mock for unit tests
  return {
    collection: () => ({
      doc: (id: string) => ({
        get: async () => {
          const found = editions.find((e) => e.id === id);
          return {
            data: () => found,
            exists: Boolean(found),
            id,
          };
        },
        update: async (data: Record<string, unknown>) => {
          const found = editions.find((e) => e.id === id);
          if (found === undefined) return Promise.reject(new Error(`Missing edition ${id}`));
          updates.push({ data, id });
          Object.assign(found, data);
        },
      }),
      orderBy: () => ({
        limit: () => ({
          get: async () => ({
            docs: editions.map((e) => ({
              data: () => e,
              id: String(e.id),
            })),
          }),
        }),
      }),
    }),
    runTransaction: async <T>(
      fn: (tx: {
        get: (ref: { get: () => Promise<unknown> }) => Promise<unknown>;
        update: (
          ref: { update: (data: Record<string, unknown>) => Promise<void> },
          data: Record<string, unknown>,
        ) => Promise<void>;
      }) => Promise<T>,
    ) => {
      const tx = {
        get: (ref: { get: () => Promise<unknown> }) => ref.get(),
        update: (
          ref: { update: (data: Record<string, unknown>) => Promise<void> },
          data: Record<string, unknown>,
        ) => ref.update(data),
      };
      return fn(tx);
    },
  } as unknown as FirebaseFirestore.Firestore;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('NewsletterQueries', () => {
  describe('listEditions', () => {
    it('returns decoded editions', async () => {
      const db = makeMockDb([MOCK_EDITION]);
      const queries = makeNewsletterQueries(db);

      const result = await Effect.runPromise(queries.listEditions());

      expect(result).toHaveLength(1);
      expect(result[0]?.id).toBe('2026-05-28');
      expect(result[0]?.status).toBe('draft');
      expect(result[0]?.sections[0]?.stories[0]?.headline).toBe('Charizard Wins NAIC');
    });

    it('returns empty array when no editions', async () => {
      const db = makeMockDb([]);
      const queries = makeNewsletterQueries(db);

      const result = await Effect.runPromise(queries.listEditions());
      expect(result).toHaveLength(0);
    });

    it('drops an undecodable edition instead of throwing', async () => {
      const db = makeMockDb([MOCK_EDITION, { id: 'broken', status: 'draft' }]);
      const queries = makeNewsletterQueries(db);

      const result = await Effect.runPromise(queries.listEditions());
      expect(result.map((e) => e.id)).toEqual(['2026-05-28']);
    });

    it('drops an edition with malformed publishedAt', async () => {
      const db = makeMockDb([
        MOCK_EDITION,
        { ...MOCK_EDITION, id: '2026-06-04', publishedAt: 'not-a-date' },
      ]);
      const queries = makeNewsletterQueries(db);

      const result = await Effect.runPromise(queries.listEditions());
      expect(result.map((e) => e.id)).toEqual(['2026-05-28']);
    });
  });

  describe('getEdition', () => {
    it('returns a single edition by id', async () => {
      const db = makeMockDb([MOCK_EDITION]);
      const queries = makeNewsletterQueries(db);

      const result = await Effect.runPromise(queries.getEdition('2026-05-28'));

      expect(result.id).toBe('2026-05-28');
      expect(result.intro).toBe('This week in Pokémon TCG...');
    });

    it('fails with EditionNotFoundError for missing id', async () => {
      const db = makeMockDb([]);
      const queries = makeNewsletterQueries(db);

      const exit = await Effect.runPromiseExit(queries.getEdition('2099-01-01'));

      expect(exit._tag).toBe('Failure');
    });

    it('fails with a typed FirestoreDecodeError for a malformed edition instead of throwing', async () => {
      const db = makeMockDb([{ id: '2026-06-04', status: 'draft' }]);
      const queries = makeNewsletterQueries(db);

      const exit = await Effect.runPromiseExit(queries.getEdition('2026-06-04'));

      expect(exit._tag).toBe('Failure');
      if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
      expect(exit.cause.error).toMatchObject({ _tag: 'FirestoreDecodeError', docId: '2026-06-04' });
    });

    it('fails with a typed FirestoreDecodeError for malformed publishedAt', async () => {
      const db = makeMockDb([{ ...MOCK_EDITION, publishedAt: 'not-a-date' }]);
      const queries = makeNewsletterQueries(db);

      const exit = await Effect.runPromiseExit(queries.getEdition('2026-05-28'));

      expect(exit._tag).toBe('Failure');
      if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
      expect(exit.cause.error).toMatchObject({ _tag: 'FirestoreDecodeError', docId: '2026-05-28' });
    });
  });

  describe('publishEdition', () => {
    it('sets publishedAt and approves a draft in one update', async () => {
      const editions: Record<string, unknown>[] = [{ ...MOCK_EDITION }];
      const updates: { data: Record<string, unknown>; id: string }[] = [];
      const db = makeMockDb(editions, updates);
      const queries = makeNewsletterQueries(db);

      await Effect.runPromise(queries.publishEdition('2026-05-28', '2026-12-20T05:00:00.000Z'));

      expect(updates).toEqual([{
        data: { publishedAt: '2026-12-20T05:00:00.000Z', status: 'approved' },
        id: '2026-05-28',
      }]);
      expect(editions[0]?.publishedAt).toBe('2026-12-20T05:00:00.000Z');
      expect(editions[0]?.status).toBe('approved');
    });

    it('allows publishing an approved edition without publishedAt', async () => {
      const editions: Record<string, unknown>[] = [{ ...MOCK_EDITION, status: 'approved' }];
      const updates: { data: Record<string, unknown>; id: string }[] = [];
      const queries = makeNewsletterQueries(makeMockDb(editions, updates));

      await Effect.runPromise(queries.publishEdition('2026-05-28', '2026-12-20T05:00:00.000Z'));

      expect(updates).toHaveLength(1);
      expect(editions[0]?.publishedAt).toBe('2026-12-20T05:00:00.000Z');
    });

    it('refuses already published, sending, and sent editions without updating', async () => {
      const cases = [
        { ...MOCK_EDITION, publishedAt: '2026-12-19T05:00:00.000Z' },
        { ...MOCK_EDITION, status: 'sending' },
        { ...MOCK_EDITION, status: 'sent' },
      ];
      for (const edition of cases) {
        const updates: { data: Record<string, unknown>; id: string }[] = [];
        const queries = makeNewsletterQueries(makeMockDb([edition], updates));

        const exit = await Effect.runPromiseExit(
          queries.publishEdition('2026-05-28', '2026-12-20T05:00:00.000Z'),
        );

        expect(exit._tag).toBe('Failure');
        if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') continue;
        expect(exit.cause.error).toMatchObject({ _tag: 'EditionPublishConflictError' });
        expect(updates).toHaveLength(0);
      }
    });
  });

  describe('setPublishedAt', () => {
    it('writes only publishedAt', async () => {
      const editions = [{ ...MOCK_EDITION, status: 'sent' }];
      const updates: { data: Record<string, unknown>; id: string }[] = [];
      const queries = makeNewsletterQueries(makeMockDb(editions, updates));

      await Effect.runPromise(queries.setPublishedAt('2026-05-28', '2026-05-28T08:00:00.000Z'));

      expect(updates).toEqual([{
        data: { publishedAt: '2026-05-28T08:00:00.000Z' },
        id: '2026-05-28',
      }]);
    });
  });

  describe('transitionEditionStatus', () => {
    it('transitions approved to sending', async () => {
      const editions: Record<string, unknown>[] = [{ ...MOCK_EDITION, status: 'approved' }];
      const updates: { data: Record<string, unknown>; id: string }[] = [];
      const queries = makeNewsletterQueries(makeMockDb(editions, updates));

      await Effect.runPromise(
        queries.transitionEditionStatus('2026-05-28', 'approved', 'sending'),
      );

      expect(updates).toEqual([{
        data: { status: 'sending' },
        id: '2026-05-28',
      }]);
    });

    it('transitions sending to sent with sentAt', async () => {
      const editions: Record<string, unknown>[] = [{ ...MOCK_EDITION, status: 'sending' }];
      const updates: { data: Record<string, unknown>; id: string }[] = [];
      const queries = makeNewsletterQueries(makeMockDb(editions, updates));

      await Effect.runPromise(
        queries.transitionEditionStatus('2026-05-28', 'sending', 'sent', '2026-12-20T15:00:00.000Z'),
      );

      expect(updates).toEqual([{
        data: { sentAt: '2026-12-20T15:00:00.000Z', status: 'sent' },
        id: '2026-05-28',
      }]);
    });

    it('fails with a conflict when expected status does not match', async () => {
      const editions: Record<string, unknown>[] = [{ ...MOCK_EDITION, status: 'sending' }];
      const updates: { data: Record<string, unknown>; id: string }[] = [];
      const queries = makeNewsletterQueries(makeMockDb(editions, updates));

      const exit = await Effect.runPromiseExit(
        queries.transitionEditionStatus('2026-05-28', 'approved', 'sending'),
      );

      expect(exit._tag).toBe('Failure');
      if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
      expect(exit.cause.error).toMatchObject({
        _tag: 'EditionStatusConflictError',
        actualStatus: 'sending',
        editionId: '2026-05-28',
        expectedStatus: 'approved',
      });
      expect(updates).toEqual([]);
    });

    it('fails with a conflict for a missing edition', async () => {
      const updates: { data: Record<string, unknown>; id: string }[] = [];
      const queries = makeNewsletterQueries(makeMockDb([], updates));

      const exit = await Effect.runPromiseExit(
        queries.transitionEditionStatus('2026-05-28', 'approved', 'sending'),
      );

      expect(exit._tag).toBe('Failure');
      if (exit._tag !== 'Failure' || exit.cause._tag !== 'Fail') return;
      expect(exit.cause.error).toMatchObject({
        _tag: 'EditionStatusConflictError',
        actualStatus: 'missing',
        editionId: '2026-05-28',
        expectedStatus: 'approved',
      });
      expect(updates).toEqual([]);
    });
  });

  describe('decodeEditionDoc', () => {
    it('decodes valid edition data', () => {
      const result = decodeEditionDoc(MOCK_EDITION);
      expect(result.id).toBe('2026-05-28');
      expect(result.sections).toHaveLength(1);
    });

    it('ignores excess properties', () => {
      const result = decodeEditionDoc({ ...MOCK_EDITION, extraField: 'ignored' });
      expect(result.id).toBe('2026-05-28');
    });
  });
});
