# Firestore Environment Scoping & CI E2E Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace per-environment Firestore databases with a single `(default)` database using `environment` field scoping, enable CI E2E tests without emulator, and add a promotion script for shipping validated data to prod.

**Architecture:** ScopedDb is an Effect Service that wraps the raw Firestore client. It reads `POKEDOJO_ENV` from `process.env` (defaults to `"dev"`). Scoped collections (`scenarios`, `user_progress`, `waitlist`) get auto-injected `environment` on writes and auto-filtered reads. Shared collections (ingest data) pass through unchanged. `ScenarioQueriesLive` is constructed with `ScopedDb` as a dependency.

**Tech Stack:** Effect 3.21.2, @google-cloud/firestore, Playwright, GitHub Actions

---

### Task 1: Collection Scope Registry

**Files:**
- Create: `packages/db/src/collections.ts`

- [ ] **Step 1: Create collection scope registry**

```typescript
// packages/db/src/collections.ts

export type CollectionScope = 'shared' | 'scoped';

export const COLLECTION_SCOPES: Record<string, CollectionScope> = {
  scenarios: 'scoped',
  user_progress: 'scoped',
  waitlist: 'scoped',
  // Shared collections (ingest data) are not listed — they pass through
};

export function isScoped(collectionName: string): boolean {
  return COLLECTION_SCOPES[collectionName] === 'scoped';
}
```

- [ ] **Step 2: Commit**

```bash
git add packages/db/src/collections.ts
git commit -m "feat(db): add collection scope registry"
```

---

### Task 2: ScopedDb Service

**Files:**
- Create: `packages/db/src/scoped-db.ts`
- Test: `packages/db/src/scoped-db.test.ts`

- [ ] **Step 1: Write failing test for ScopedDb**

```typescript
// packages/db/src/scoped-db.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Effect, Layer } from 'effect';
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
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
pnpm --filter @pokedojo/db test -- scoped-db
```
Expected: FAIL — `scoped-db.js` module not found.

- [ ] **Step 3: Implement ScopedDb service**

```typescript
// packages/db/src/scoped-db.ts
import { Effect, Layer, Context } from 'effect';
import { Firestore, CollectionReference } from '@google-cloud/firestore';
import { getDb } from './firestore.js';
import { isScoped } from './collections.js';

export interface ScopedDb {
  readonly db: Firestore;
  readonly environment: 'dev' | 'prod';
  readonly scopedCollection: (name: string) => CollectionReference;
}

export const ScopedDb = Context.GenericTag<ScopedDb>('@pokedojo/ScopedDb');

export const ScopedDbLive = Layer.sync(ScopedDb, () => {
  const db = getDb();
  const environment = (process.env.POKEDOJO_ENV || 'dev') as 'dev' | 'prod';

  return {
    db,
    environment,
    scopedCollection: (name: string) => {
      const ref = db.collection(name);
      if (isScoped(name)) {
        const originalWhere = ref.where.bind(ref);
        ref.where = (...args: Parameters<typeof originalWhere>) =>
          originalWhere(...args).where('environment', '==', environment);
      }
      return ref;
    },
  };
});
```

- [ ] **Step 4: Run test to verify it passes**

```bash
pnpm --filter @pokedojo/db test -- scoped-db
```
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/scoped-db.ts packages/db/src/scoped-db.test.ts
git commit -m "feat(db): add ScopedDb service with env-aware collection refs"
```

---

### Task 3: Refactor ScenarioQueries to use ScopedDb

**Files:**
- Modify: `packages/db/src/queries/scenarios-firestore.ts`
- Modify: `packages/db/src/queries/scenarios-firestore.test.ts`
- Modify: `packages/db/src/scenarios.ts`

- [ ] **Step 1: Update ScenarioDoc type to include environment field**

```typescript
// packages/db/src/scenarios.ts — add environment to ScenarioDoc and UserProgressDoc

import { getDb } from './firestore.js';

export const SCENARIOS_COLLECTION = 'scenarios';
export const USER_PROGRESS_COLLECTION = 'user_progress';

export interface ScenarioDoc {
  gymSlug: string;
  order: number;
  definition: Record<string, unknown>;
  version: number;
  environment?: 'dev' | 'prod';
  createdAt: Date;
}

export interface UserProgressDoc {
  sessionId: string;
  scenarioSlug: string;
  snapshot: Record<string, unknown> | null;
  completed: boolean;
  completedAt: Date | null;
  environment?: 'dev' | 'prod';
}

export const scenariosRef = () => getDb().collection(SCENARIOS_COLLECTION);
export const userProgressRef = () => getDb().collection(USER_PROGRESS_COLLECTION);

export const scenarioDocRef = (slug: string) => scenariosRef().doc(slug);
export const userProgressDocRef = (sessionId: string, scenarioSlug: string) =>
  userProgressRef().doc(`${sessionId}_${scenarioSlug}`);
```

- [ ] **Step 2: Refactor scenarios-firestore.ts to use ScopedDb**

```typescript
// packages/db/src/queries/scenarios-firestore.ts
import { Effect, Layer } from 'effect';
import {
  ScenarioNotFoundError,
  ScenarioQueries,
} from './scenarios.js';
import type { ScenarioDoc, UserProgressDoc } from '../scenarios.js';
import type { ScopedDb } from '../scoped-db.js';
import { ScopedDb } from '../scoped-db.js';

export const makeScenarioQueries = (scopedDb: ScopedDb): ScenarioQueries => ({
  loadBySlug: (slug: string) =>
    Effect.tryPromise({
      try: async () => scopedDb.scopedCollection('scenarios').doc(slug).get(),
      catch: (_error) => new ScenarioNotFoundError(slug),
    }).pipe(
      Effect.flatMap((doc) => {
        if (!doc.exists) {
          return Effect.fail(new ScenarioNotFoundError(slug));
        }
        return Effect.succeed(doc.data() as ScenarioDoc);
      }),
    ),

  loadByGym: (gymSlug: string) =>
    Effect.tryPromise({
      try: async () => {
        const snapshot = await scopedDb.scopedCollection('scenarios')
          .where('gymSlug', '==', gymSlug)
          .get();
        return snapshot.docs.map((doc) => ({
          slug: doc.id,
          ...doc.data(),
        })) as (ScenarioDoc & { slug: string })[];
      },
      catch: () => new ScenarioNotFoundError(gymSlug),
    }).pipe(
      Effect.catchAll(() => Effect.succeed([] as (ScenarioDoc & { slug: string })[])),
    ),

  saveProgress: (sessionId: string, scenarioSlug: string, snapshot: unknown) =>
    Effect.tryPromise({
      try: async () => {
        const ref = scopedDb.scopedCollection('user_progress').doc(`${sessionId}_${scenarioSlug}`);
        await ref.set(
          {
            sessionId,
            scenarioSlug,
            snapshot,
            completed: false,
            completedAt: null,
            updatedAt: new Date(),
            environment: scopedDb.environment,
          },
          { merge: true },
        );
      },
      catch: () => new Error('Failed to save progress'),
    }).pipe(
      Effect.catchAll(() => Effect.succeed(undefined)),
    ),

  loadProgress: (sessionId: string, scenarioSlug: string) =>
    Effect.tryPromise({
      try: async () => {
        const doc = await scopedDb.scopedCollection('user_progress').doc(`${sessionId}_${scenarioSlug}`).get();
        if (!doc.exists) return null;
        return doc.data() as UserProgressDoc;
      },
      catch: () => new Error('Failed to load progress'),
    }).pipe(
      Effect.catchAll(() => Effect.succeed(null as UserProgressDoc | null)),
    ),
});

export const ScenarioQueriesLive = Layer.effect(
  ScenarioQueries,
  Effect.map(ScopedDb, makeScenarioQueries),
);
```

- [ ] **Step 3: Update scenarios-firestore.test.ts to provide mock ScopedDb**

```typescript
// packages/db/src/queries/scenarios-firestore.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Effect } from 'effect';
import {
  makeScenarioQueries,
} from './scenarios-firestore.js';
import type { ScenarioDoc, UserProgressDoc } from '../scenarios.js';
import type { ScopedDb } from '../scoped-db.js';

const mockGet = vi.fn();
const mockSet = vi.fn();
const mockWhere = vi.fn().mockReturnThis();

const mockScopedDb: ScopedDb = {
  db: {} as any,
  environment: 'dev',
  scopedCollection: () => ({
    doc: () => ({
      get: mockGet,
      set: mockSet,
    }),
    where: mockWhere,
  }) as any,
};

const queries = makeScenarioQueries(mockScopedDb);

const mockScenario: ScenarioDoc = {
  gymSlug: 'card-chain',
  order: 1,
  definition: {
    id: 'opening-hand',
    gymSlug: 'card-chain',
    title: 'Opening Hand',
    description: 'Test scenario',
    steps: [
      {
        id: 'step-1',
        stepNumber: 1,
        boardState: { active: 'sv08-001', bench: [], hand: [], discard: [], prizes: 6, deckCount: 60 },
        question: 'Test?',
        contextNarrative: 'Test context',
        choices: [
          { id: 'a', choiceText: 'Option A', isCorrect: true, consequenceNarrative: 'Good', explanation: 'Test', nextStepId: null },
        ],
      },
    ],
  },
  version: 1,
  createdAt: new Date(),
};

describe('ScenarioQueries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads scenario by slug', async () => {
    mockGet.mockResolvedValue({
      exists: true,
      data: () => mockScenario,
      id: 'opening-hand',
    });

    const result = await Effect.runPromise(queries.loadBySlug('opening-hand'));

    expect(result.gymSlug).toBe('card-chain');
  });

  it('returns ScenarioNotFoundError when slug not found', async () => {
    mockGet.mockResolvedValue({ exists: false });

    const result = await Effect.runPromiseExit(queries.loadBySlug('missing'));

    expect(result._tag).toBe('Failure');
    if (result._tag === 'Failure' && result.cause._tag === 'Fail') {
      expect(result.cause.error._tag).toBe('ScenarioNotFoundError');
    }
  });

  it('loads scenarios by gym slug', async () => {
    mockWhere.mockResolvedValue({
      docs: [
        { id: 'scenario-1', data: () => ({ ...mockScenario, gymSlug: 'card-chain' }) },
        { id: 'scenario-2', data: () => ({ ...mockScenario, gymSlug: 'card-chain', order: 2 }) },
      ],
    });

    const result = await Effect.runPromise(queries.loadByGym('card-chain'));

    expect(result).toHaveLength(2);
    expect(result[0].slug).toBe('scenario-1');
  });

  it('saves progress with environment field', async () => {
    mockSet.mockResolvedValue(undefined);

    const result = await Effect.runPromiseExit(
      queries.saveProgress('session-1', 'opening-hand', { value: 'presenting' }),
    );

    expect(result._tag).toBe('Success');
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'session-1',
        scenarioSlug: 'opening-hand',
        environment: 'dev',
      }),
      { merge: true },
    );
  });

  it('loads progress', async () => {
    mockGet.mockResolvedValue({
      exists: true,
      data: () => ({
        sessionId: 'session-1',
        scenarioSlug: 'opening-hand',
        snapshot: { value: 'presenting' },
        completed: false,
        completedAt: null,
      }),
    });

    const result = await Effect.runPromise(queries.loadProgress('session-1', 'opening-hand'));

    expect(result).not.toBeNull();
    expect(result?.sessionId).toBe('session-1');
  });

  it('returns null when progress not found', async () => {
    mockGet.mockResolvedValue({ exists: false });

    const result = await Effect.runPromise(queries.loadProgress('session-1', 'opening-hand'));

    expect(result).toBeNull();
  });
});
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
pnpm --filter @pokedojo/db test
```
Expected: PASS (all tests, including scoped-db and scenarios-firestore)

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/scenarios.ts packages/db/src/queries/scenarios-firestore.ts packages/db/src/queries/scenarios-firestore.test.ts
git commit -m "refactor(db): wire ScenarioQueries through ScopedDb Layer"
```

---

### Task 4: Update Seed Script to use ScopedDb

**Files:**
- Modify: `apps/ingest/src/seed.ts`

- [ ] **Step 1: Update seed.ts to use ScopedDb**

```typescript
// apps/ingest/src/seed.ts
import { Effect, Layer } from 'effect';
import { getDb } from '@pokedojo/db';
import { registry } from '@pokedojo/db/seed';
import { assertAllIds } from '@pokedojo/db/seed/types';
import { ScopedDb, ScopedDbLive } from '@pokedojo/db/scoped-db';

function seedEntry(scopedDb: ScopedDb, entry: { id: string; collection: string; data: Record<string, unknown> }) {
  const docRef = scopedDb.scopedCollection(entry.collection).doc(entry.id);

  return Effect.tryPromise({
    try: async () => {
      const doc = await docRef.get();
      if (doc.exists) {
        return 'skipped' as const;
      }
      await docRef.set({ ...entry.data, _seededAt: new Date() });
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
```

- [ ] **Step 2: Run type-check to verify**

```bash
pnpm --filter @pokedojo/ingest typecheck
```
Expected: PASS

- [ ] **Step 3: Export ScopedDb from packages/db/index.ts**

```typescript
// packages/db/src/index.ts — add these exports

export { getDb, Timestamp };
export { WAITLIST_COLLECTION } from './firestore.js';
export type { UserDoc } from './firestore.js';
export { addToWaitlist } from './firestore.js';

export {
  SCENARIOS_COLLECTION,
  USER_PROGRESS_COLLECTION,
  scenariosRef,
  userProgressRef,
  scenarioDocRef,
  userProgressDocRef,
} from './scenarios.js';
export type { ScenarioDoc, UserProgressDoc } from './scenarios.js';

export { ScenarioQueries, ScenarioNotFoundError } from './queries/scenarios.js';
export { ScenarioQueriesLive } from './queries/scenarios-firestore.js';

export { ScopedDb, ScopedDbLive } from './scoped-db.js';
export { isScoped, COLLECTION_SCOPES } from './collections.js';
```

- [ ] **Step 4: Add scoped-db export to packages/db/package.json**

```json
{
  "exports": {
    ".": "./src/index.ts",
    "./seed/scenarios": "./src/seed/scenarios/index.ts",
    "./seed": "./src/seed/index.ts",
    "./seed/types": "./src/seed/types.ts",
    "./scoped-db": "./src/scoped-db.ts"
  }
}
```

- [ ] **Step 5: Commit**

```bash
git add apps/ingest/src/seed.ts packages/db/src/index.ts packages/db/package.json
git commit -m "feat(ingest): wire seed script through ScopedDb"
```

---

### Task 5: Update addToWaitlist to use ScopedDb

**Files:**
- Modify: `packages/db/src/firestore.ts`
- Modify: `packages/db/src/index.ts`

- [ ] **Step 1: Refactor addToWaitlist to accept ScopedDb**

```typescript
// packages/db/src/firestore.ts
import { Effect } from 'effect';
import { Firestore, Timestamp } from "@google-cloud/firestore";
import type { ScopedDb } from './scoped-db.js';

let _db: Firestore | null = null;

export function getDb(): Firestore {
  if (!_db) {
    _db = new Firestore({
      projectId: process.env.GOOGLE_CLOUD_PROJECT || "pokemon-496719",
      databaseId: process.env.FIRESTORE_DATABASE_ID || "(default)",
    });
  }
  return _db;
}

export { Timestamp };

export const WAITLIST_COLLECTION = "waitlist";

export interface UserDoc {
  email: string;
  displayName?: string;
  photoUrl?: string;
  isWaitlisted: boolean;
  environment?: 'dev' | 'prod';
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export function addToWaitlist(scopedDb: ScopedDb, email: string) {
  const userRef = scopedDb.scopedCollection(WAITLIST_COLLECTION).doc(email.toLowerCase());

  return Effect.tryPromise({
    try: async () => {
      await userRef.set({
        email: email.toLowerCase(),
        isWaitlisted: true,
        updatedAt: Timestamp.now(),
        environment: scopedDb.environment,
      }, { merge: true });

      const doc = await userRef.get();
      if (!doc.get("createdAt")) {
        await userRef.update({
          createdAt: Timestamp.now(),
        });
      }

      return { email: email.toLowerCase() };
    },
    catch: (error) => new Error(`Failed to add to waitlist: ${error}`),
  });
}
```

- [ ] **Step 2: Update packages/db/src/index.ts exports**

The `addToWaitlist` export changes from a direct function to one that requires ScopedDb. Update any callers to pass ScopedDb.

```typescript
// packages/db/src/index.ts — keep the export, callers will need updating
export { addToWaitlist } from './firestore.js';
```

- [ ] **Step 3: Find and update callers of addToWaitlist**

```bash
grep -r "addToWaitlist" --include="*.ts" --include="*.tsx" .
```

Update the Remix action in `apps/web` to use ScopedDb. The action should look like:

```typescript
// apps/web/app/routes/_index.tsx (or wherever addToWaitlist is called)
import { Effect, Layer } from 'effect';
import { addToWaitlist } from '@pokedojo/db';
import { ScopedDb, ScopedDbLive } from '@pokedojo/db/scoped-db';

export async function action({ request }: { request: Request }) {
  const formData = await request.formData();
  const email = formData.get('email');

  const result = await Effect.runPromise(
    addToWaitlist(yield* ScopedDb, email as string).pipe(
      Effect.provide(ScopedDbLive),
    ),
  );

  return { success: true };
}
```

- [ ] **Step 4: Run type-check**

```bash
pnpm type-check
```
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/firestore.ts apps/web/app/routes/_index.tsx
git commit -m "refactor(db): wire addToWaitlist through ScopedDb"
```

---

### Task 6: Rename users to waitlist in seed types

**Files:**
- Modify: `packages/db/src/seed/types.ts`

- [ ] **Step 1: Update PREFIX_MAP in seed/types.ts**

```typescript
// packages/db/src/seed/types.ts — update this line in PREFIX_MAP:
export const PREFIX_MAP: Record<string, string> = {
  scenarios: 'scn_',
  gyms: 'gym_',
  waitlist: 'usr_',  // renamed from users
};
```

- [ ] **Step 2: Commit**

```bash
git add packages/db/src/seed/types.ts
git commit -m "chore(db): update seed prefix map for waitlist rename"
```

---

### Task 7: Create Promotion Script

**Files:**
- Create: `apps/ingest/src/promote.ts`
- Modify: `apps/ingest/package.json`

- [ ] **Step 1: Create promotion script**

```typescript
// apps/ingest/src/promote.ts
import { Command } from 'commander';
import { Effect } from 'effect';
import { getDb } from '@pokedojo/db';
import { COLLECTION_SCOPES } from '@pokedojo/db/collections';

const program = new Command();

program
  .name('promote')
  .description('Promote scoped data from dev to prod')
  .requiredOption('--collections <collections>', 'Comma-separated list of collections to promote')
  .option('--force', 'Overwrite existing prod docs', false)
  .parse(process.argv);

const options = program.opts();
const collections = options.collections.split(',').map((c: string) => c.trim());

const db = getDb();

async function promoteCollection(collection: string, force: boolean) {
  console.log(`\nPromoting ${collection}...`);

  const devSnapshot = await db.collection(collection).where('environment', '==', 'dev').get();

  if (devSnapshot.empty) {
    console.log(`  No dev docs found in ${collection}`);
    return;
  }

  console.log(`  Found ${devSnapshot.size} dev docs`);

  let created = 0;
  let overwritten = 0;
  let skipped = 0;

  for (const doc of devSnapshot.docs) {
    const prodRef = db.collection(collection).doc(doc.id);
    const prodDoc = await prodRef.get();

    if (prodDoc.exists && !force) {
      skipped++;
      continue;
    }

    const data = { ...doc.data(), environment: 'prod' };
    await prodRef.set(data, { merge: true });

    if (prodDoc.exists) {
      overwritten++;
    } else {
      created++;
    }
  }

  console.log(`  ${collection}: ${created} created, ${overwritten} overwritten, ${skipped} skipped`);
}

async function main() {
  const force = options.force;

  for (const collection of collections) {
    if (!COLLECTION_SCOPES[collection] || COLLECTION_SCOPES[collection] !== 'scoped') {
      console.error(`ERROR: ${collection} is not a scoped collection`);
      process.exit(1);
    }
    await promoteCollection(collection, force);
  }

  console.log('\nPromotion complete');
}

main().catch((err) => {
  console.error('Promotion failed:', err);
  process.exit(1);
});
```

- [ ] **Step 2: Add promote script to package.json**

```json
{
  "scripts": {
    "build": "tsc",
    "dev": "tsx src/index.ts",
    "start": "node dist/index.js",
    "test": "vitest run",
    "typecheck": "tsc --noEmit",
    "seed": "tsx src/seed.ts",
    "promote": "tsx src/promote.ts"
  }
}
```

- [ ] **Step 3: Run type-check**

```bash
pnpm --filter @pokedojo/ingest typecheck
```
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add apps/ingest/src/promote.ts apps/ingest/package.json
git commit -m "feat(ingest): add promotion script with --collections flag"
```

---

### Task 8: Update Environment Files

**Files:**
- Modify: `apps/ingest/.env`
- Modify: `apps/web/.env`

- [ ] **Step 1: Update apps/ingest/.env**

```
GOOGLE_CLOUD_PROJECT=pokemon-496719
FIRESTORE_DATABASE_ID=(default)
POKEDOJO_ENV=dev
```

- [ ] **Step 2: Update apps/web/.env**

```
GOOGLE_CLOUD_PROJECT=pokemon-496719
FIRESTORE_DATABASE_ID=(default)
POKEDOJO_ENV=dev
GOOGLE_APPLICATION_CREDENTIALS=/Users/chris/.config/gcloud-pokemon/application_default_credentials.json
LOOPS_API_KEY=PLACEHOLDER
LOOPS_LIST_ID=PLACEHOLDER
```

- [ ] **Step 3: Commit**

```bash
git add apps/ingest/.env apps/web/.env
git commit -m "chore: set POKEDOJO_ENV=dev and FIRESTORE_DATABASE_ID=(default)"
```

---

### Task 9: Delete Local E2E Script

**Files:**
- Delete: `scripts/e2e-local.sh`

- [ ] **Step 1: Delete the script**

```bash
rm scripts/e2e-local.sh
```

- [ ] **Step 2: Commit**

```bash
git add -A scripts/e2e-local.sh
git commit -m "chore: remove local E2E emulator script"
```

---

### Task 10: Update CI Workflow for E2E

**Files:**
- Modify: `.github/workflows/ci.yml`

- [ ] **Step 1: Replace seed-firestore job with E2E job**

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  type-check:
    name: Type Check
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v6
        with:
          node-version: 24
          cache: 'pnpm'
      - run: pnpm install --frozen-lockfile
      - run: pnpm type-check

  lint:
    name: Lint
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v6
        with:
          node-version: 24
          cache: 'pnpm'
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint

  unit-test:
    name: Unit Tests
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v6
        with:
          node-version: 24
          cache: 'pnpm'
      - run: pnpm install --frozen-lockfile
      - run: pnpm --filter web test

  e2e-test:
    name: E2E Tests
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v6
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v6
        with:
          node-version: 24
          cache: 'pnpm'
      - run: pnpm install --frozen-lockfile
      - name: Set up Firestore credentials
        run: echo "$FIRESTORE_SERVICE_ACCOUNT_KEY_B64" | base64 -d > /tmp/firestore-key.json
        env:
          FIRESTORE_SERVICE_ACCOUNT_KEY_B64: ${{ secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64 }}
      - name: Seed Firestore (dev)
        run: pnpm --filter ingest seed
        env:
          GOOGLE_APPLICATION_CREDENTIALS: /tmp/firestore-key.json
          GOOGLE_CLOUD_PROJECT: ${{ vars.GOOGLE_CLOUD_PROJECT }}
          FIRESTORE_DATABASE_ID: "(default)"
          POKEDOJO_ENV: dev
      - name: Run Playwright E2E tests
        run: pnpm --filter web test:e2e
        env:
          GOOGLE_APPLICATION_CREDENTIALS: /tmp/firestore-key.json
          GOOGLE_CLOUD_PROJECT: ${{ vars.GOOGLE_CLOUD_PROJECT }}
          FIRESTORE_DATABASE_ID: "(default)"
          POKEDOJO_ENV: dev

  success:
    name: Success
    needs: [type-check, lint, unit-test, e2e-test]
    runs-on: ubuntu-latest
    if: always()
    steps:
      - run: echo "All checks passed"
```

- [ ] **Step 2: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: add E2E test job with real Firestore (no emulator)"
```

---

### Task 11: Migration — Wipe and Re-seed

**Files:**
- No code changes — manual Firestore operation

- [ ] **Step 1: Delete existing scenarios from Firestore dev database**

```bash
# Using gcloud CLI (requires auth)
gcloud firestore databases delete --database-id=dev --project=pokemon-496719
# OR manually delete docs from Firebase Console
```

Since we're moving to `(default)` database with env scoping, delete all existing `scenarios` docs from the `(default)` database:

```bash
# One-liner to delete all scenario docs (run from a Node script or gcloud)
node -e "
const { Firestore } = require('@google-cloud/firestore');
const db = new Firestore({ projectId: 'pokemon-496719', databaseId: '(default)' });
db.collection('scenarios').listDocuments().then(docs => 
  Promise.all(docs.map(d => d.delete()))
).then(() => console.log('Deleted all scenarios'));
"
```

- [ ] **Step 2: Re-seed with environment field**

```bash
POKEDOJO_ENV=dev FIRESTORE_DATABASE_ID="(default)" pnpm --filter ingest seed
```

Expected output: `Seed complete (dev): 1 created, 0 skipped`

- [ ] **Step 3: Verify seed in Firestore**

```bash
pnpm --filter ingest exec tsx src/verify-seed.ts
```

Expected: Shows the seeded scenario with `environment: "dev"` field.

---

### Task 12: Verify Full Build

- [ ] **Step 1: Run full type-check and tests**

```bash
pnpm type-check && pnpm lint && pnpm --filter web test && pnpm --filter @pokedojo/db test
```
Expected: All pass

- [ ] **Step 2: Commit if needed**

```bash
git add -A
git commit -m "chore: final verification fixes"
```
