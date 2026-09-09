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

function makeMockDb(editions: Record<string, unknown>[]) {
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
