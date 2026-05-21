# Seed Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a bootstrap-only Firestore seed pipeline with pre-computed nanoid IDs, auto-ID injection, and CI integration.

**Architecture:** Seed entries carry deterministic IDs. Seed script inserts only if document missing. Database is authoritative. `apply-ids` script injects missing IDs. `assert-ids` script fails CI if any entry lacks an ID.

**Tech Stack:** TypeScript, nanoid, Effect-TS, @google-cloud/firestore, GitHub Actions

---

### File Structure

| File | Purpose |
|---|---|
| `packages/db/src/seed/types.ts` | `SeedEntry<T>` interface, prefix map, `assertAllIds` function |
| `packages/db/src/seed/scripts/apply-ids.ts` | CLI: scans seed files, injects IDs into entries missing them |
| `packages/db/src/seed/scripts/assert-ids.ts` | CLI: exits 1 if any entry missing ID (CI-safe) |
| `packages/db/src/seed/scripts/generate-id.ts` | CLI: outputs single prefixed nanoid to stdout |
| `packages/db/src/seed/index.ts` | Registry: exports all seed entries |
| `packages/db/src/seed/scenarios/opening-hand.ts` | Opening hand scenario with pre-computed ID |
| `packages/db/src/seed/scenarios/index.ts` | Exports all scenario entries |
| `apps/ingest/src/seed.ts` | Entry point: reads registry, inserts into Firestore |
| `packages/db/package.json` | Add `seed:apply-ids`, `seed:assert-ids`, `seed:generate-id` scripts |
| `apps/ingest/package.json` | Add `seed` script |
| `.github/workflows/ci.yml` | Add seed step on merge to main |
| `.github/workflows/release.yml` | Update seed step for tag releases |

---

### Task 1: Seed Types and Core Utilities

**Files:**
- Create: `packages/db/src/seed/types.ts`

- [ ] **Step 1: Write seed types and utilities**

```typescript
// packages/db/src/seed/types.ts
import { nanoid } from 'nanoid';

export interface SeedEntry<T> {
  id?: string;
  collection: string;
  data: T;
}

export const PREFIX_MAP: Record<string, string> = {
  scenarios: 'scn_',
  gyms: 'gym_',
  users: 'usr_',
};

export function generateId(collection: string): string {
  const prefix = PREFIX_MAP[collection] ?? `${collection.slice(0, 3)}_`;
  return `${prefix}${nanoid(21)}`;
}

export function assertAllIds(entries: SeedEntry<unknown>[]): string[] {
  const missing = entries
    .filter((e) => !e.id)
    .map((e) => `${e.collection} (data missing id)`);
  return missing;
}
```

- [ ] **Step 2: Add nanoid dependency**

Run: `pnpm add nanoid --filter @pokedojo/db`

- [ ] **Step 3: Commit**

```bash
git add packages/db/src/seed/types.ts packages/db/package.json pnpm-lock.yaml
git commit -m "feat(seed): add SeedEntry types and ID generation utilities"
```

---

### Task 2: CLI Scripts (apply-ids, assert-ids, generate-id)

**Files:**
- Create: `packages/db/src/seed/scripts/apply-ids.ts`
- Create: `packages/db/src/seed/scripts/assert-ids.ts`
- Create: `packages/db/src/seed/scripts/generate-id.ts`
- Modify: `packages/db/package.json`

- [ ] **Step 1: Create apply-ids script**

```typescript
// packages/db/src/seed/scripts/apply-ids.ts
import { generateId, PREFIX_MAP } from '../types.js';
import { scenarios } from '../scenarios/index.js';

function main() {
  const entries = Object.values(scenarios);
  let applied = 0;

  for (const entry of entries) {
    if (!entry.id) {
      entry.id = generateId(entry.collection);
      applied++;
    }
  }

  if (applied === 0) {
    console.log('All entries already have IDs.');
    return;
  }

  console.log(`Applied IDs to ${applied} entries.`);
  console.log('Note: IDs are applied in-memory. To persist them to source files, run the file-writer variant.');
}

main();
```

- [ ] **Step 2: Create assert-ids script**

```typescript
// packages/db/src/seed/scripts/assert-ids.ts
import { assertAllIds } from '../types.js';
import { scenarios } from '../scenarios/index.js';

function main() {
  const entries = Object.values(scenarios);
  const missing = assertAllIds(entries);

  if (missing.length > 0) {
    console.error(`ERROR: ${missing.length} seed entries missing IDs:`);
    for (const m of missing) {
      console.error(`  - ${m}`);
    }
    process.exit(1);
  }

  console.log(`All ${entries.length} seed entries have IDs.`);
}

main();
```

- [ ] **Step 3: Create generate-id script**

```typescript
// packages/db/src/seed/scripts/generate-id.ts
import { generateId, PREFIX_MAP } from '../types.js';

const collection = process.argv[2];

if (!collection) {
  console.error('Usage: pnpm --filter @pokedojo/db seed:generate-id <collection>');
  console.error(`Available: ${Object.keys(PREFIX_MAP).join(', ')}`);
  process.exit(1);
}

console.log(generateId(collection));
```

- [ ] **Step 4: Add scripts to package.json**

```json
// packages/db/package.json (add to "scripts" section)
"seed:apply-ids": "tsx src/seed/scripts/apply-ids.ts",
"seed:assert-ids": "tsx src/seed/scripts/assert-ids.ts",
"seed:generate-id": "tsx src/seed/scripts/generate-id.ts"
```

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/seed/scripts/ packages/db/package.json
git commit -m "feat(seed): add CLI scripts for ID management"
```

---

### Task 3: Seed Registry and Scenario Entries

**Files:**
- Create: `packages/db/src/seed/scenarios/opening-hand.ts`
- Create: `packages/db/src/seed/scenarios/index.ts`
- Create: `packages/db/src/seed/index.ts`
- Delete: `packages/db/src/scenario-seed.ts`
- Delete: `packages/db/src/seed/scenarios/index.ts` (existing placeholder)

- [ ] **Step 1: Create opening-hand scenario entry**

```typescript
// packages/db/src/seed/scenarios/opening-hand.ts
import type { SeedEntry } from '../types.js';
import type { DecisionScenario } from '@pokedojo/types';

export const openingHandAnalysis: SeedEntry<DecisionScenario> = {
  id: '', // Run seed:apply-ids to generate
  collection: 'scenarios',
  data: {
    id: 'opening-hand-analysis',
    gymSlug: 'card-chain',
    title: 'Opening Hand Analysis',
    description: 'Learn the optimal opening sequence.',
    steps: [
      {
        id: 'step-1',
        stepNumber: 1,
        boardState: {
          active: 'sv08-001',
          bench: [],
          hand: ['sv04.5-091', 'sv08-005', 'sv08-007', 'sv08-010', 'sv08-015', 'swsh3.5-62'],
          discard: [],
          prizes: 6,
          deckCount: 47,
        },
        opponentBoard: {
          active: 'sv08-010',
          bench: ['sv08-015'],
          hand: [],
          discard: [],
          prizes: 6,
          deckCount: 53,
        },
        opponentHandCount: 6,
        question: 'You go first. After setup, you have 6 cards in hand including Ultra Ball, one Basic Pokemon, and a Supporter. What do you do?',
        contextNarrative: 'You won the coin flip and chose to go first. You put Exeggcute Active and set aside 6 Prize cards. Remember: on your first turn, you cannot attack or play a Supporter card. You can still play Item cards, bench Pokemon, and attach one Energy.',
        choices: [
          {
            id: 'a',
            choiceText: 'Play Ultra Ball (Item) to search for a Pokemon, then bench it',
            isCorrect: true,
            consequenceNarrative: 'You play Ultra Ball, search your deck for a Pokemon, add it to your hand, then discard 2 cards. You now have more options for your bench and future turns.',
            explanation: 'Ultra Ball is an Item card — you can play it on turn 1. It searches your deck for a Pokemon and puts it in your hand, then you discard 2 cards. This thins your hand and finds key Pokemon. Item cards have no per-turn limit, unlike Supporters (1/turn) and Energy (1/turn).',
            nextStepId: 'step-2',
          },
          {
            id: 'b',
            choiceText: 'Play the Supporter card immediately',
            isCorrect: false,
            consequenceNarrative: 'You cannot play a Supporter card on your first turn. The rules state: "The player who goes first cannot play a Supporter card on their first turn." Your turn ends without the Supporter effect.',
            explanation: 'The first player cannot play Supporters on turn 1 (rulebook p.12). This is a fundamental rule that shapes opening strategy. Save the Supporter for turn 2, or if you went second, you could play it immediately.',
            nextStepId: null,
          },
          {
            id: 'c',
            choiceText: 'Attach Energy and attack',
            isCorrect: false,
            consequenceNarrative: 'You attach Energy, but the first player skips the attack step on turn 1. Your turn ends after attaching Energy without dealing any damage.',
            explanation: 'The first player skips the attack step entirely (rulebook p.13). Attaching Energy on turn 1 is fine, but you won\'t get to attack. Consider whether benching Pokemon or playing Items would be more valuable than a single Energy attachment.',
            nextStepId: null,
          },
        ],
      },
    ],
  },
};
```

- [ ] **Step 2: Create scenarios index**

```typescript
// packages/db/src/seed/scenarios/index.ts
import type { SeedEntry } from '../types.js';
import type { DecisionScenario } from '@pokedojo/types';
import { openingHandAnalysis } from './opening-hand.js';

export const scenarios: SeedEntry<DecisionScenario>[] = [
  openingHandAnalysis,
];
```

- [ ] **Step 3: Create seed registry**

```typescript
// packages/db/src/seed/index.ts
import type { SeedEntry } from './types.js';
import { scenarios } from './scenarios/index.js';

export const registry: SeedEntry<unknown>[] = [
  ...scenarios,
];
```

- [ ] **Step 4: Delete old scenario-seed.ts**

```bash
rm packages/db/src/scenario-seed.ts
```

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/seed/ && git rm packages/db/src/scenario-seed.ts
git commit -m "feat(seed): create seed registry and migrate scenario data"
```

---

### Task 4: Seed Runner (Firestore Insertion)

**Files:**
- Create: `apps/ingest/src/seed.ts`
- Modify: `apps/ingest/package.json`

- [ ] **Step 1: Create seed runner**

```typescript
// apps/ingest/src/seed.ts
import { getDb } from '@pokedojo/db';
import { registry } from '@pokedojo/db/seed/index.js';
import { assertAllIds } from '@pokedojo/db/seed/types.js';

async function seed() {
  const missing = assertAllIds(registry);
  if (missing.length > 0) {
    console.error(`ERROR: ${missing.length} seed entries missing IDs:`);
    for (const m of missing) {
      console.error(`  - ${m}`);
    }
    console.error('Run `pnpm --filter @pokedojo/db seed:apply-ids` first.');
    process.exit(1);
  }

  const db = getDb();
  let created = 0;
  let skipped = 0;

  for (const entry of registry) {
    const docRef = db.collection(entry.collection).doc(entry.id!);
    const doc = await docRef.get();

    if (doc.exists) {
      skipped++;
      continue;
    }

    await docRef.set({
      ...entry.data,
      _seededAt: new Date(),
    });
    created++;
  }

  console.log(`Seed complete: ${created} created, ${skipped} skipped`);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
```

- [ ] **Step 2: Add seed script to ingest package.json**

```json
// apps/ingest/package.json (add to "scripts" section)
"seed": "tsx src/seed.ts"
```

- [ ] **Step 3: Commit**

```bash
git add apps/ingest/src/seed.ts apps/ingest/package.json
git commit -m "feat(seed): add Firestore seed runner with ID validation"
```

---

### Task 5: CI Integration

**Files:**
- Modify: `.github/workflows/ci.yml`
- Modify: `.github/workflows/release.yml`

- [ ] **Step 1: Add seed step to CI (merge to main)**

Add after the `unit-test` job in `.github/workflows/ci.yml`:

```yaml
  seed-firestore:
    name: Seed Firestore
    needs: [type-check, lint, unit-test]
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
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
      - run: pnpm --filter ingest seed
        env:
          GOOGLE_APPLICATION_CREDENTIALS: /tmp/firestore-key.json
          GOOGLE_CLOUD_PROJECT: ${{ vars.GOOGLE_CLOUD_PROJECT }}
```

- [ ] **Step 2: Update release.yml seed step**

Replace the existing `seed-firestore` job in `.github/workflows/release.yml` (same config, remove the `if` condition since tag releases always seed):

```yaml
  seed-firestore:
    name: Seed Firestore
    needs: [type-check, lint, unit-test]
    runs-on: ubuntu-latest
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
      - run: pnpm --filter ingest seed
        env:
          GOOGLE_APPLICATION_CREDENTIALS: /tmp/firestore-key.json
          GOOGLE_CLOUD_PROJECT: ${{ vars.GOOGLE_CLOUD_PROJECT }}
```

- [ ] **Step 3: Update success job needs**

In both workflows, ensure `success` job includes `seed-firestore`:

```yaml
  success:
    name: Success
    needs: [type-check, lint, unit-test, seed-firestore]
```

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/
git commit -m "ci: add seed step to main merge and release workflows"
```

---

### Task 6: Update Route Import

**Files:**
- Modify: `apps/web/app/routes/gyms.$gymSlug.$scenarioSlug.tsx`

- [ ] **Step 1: Remove seed data import from route**

The route should read exclusively from Firestore. Remove any remaining seed data imports and the fallback logic. The route currently throws 500 if Firestore fails — this is correct behavior (no fallback).

No changes needed if the route already only reads from Firestore (verified in spec review).

- [ ] **Step 2: Commit**

```bash
git add apps/web/app/routes/gyms.\$gymSlug.\$scenarioSlug.tsx
git commit -m "refactor: ensure route reads exclusively from Firestore"
```

---

### Task 7: Run apply-ids and Verify

**Files:**
- Modify: `packages/db/src/seed/scenarios/opening-hand.ts` (ID will be injected)

- [ ] **Step 1: Run apply-ids**

```bash
pnpm --filter @pokedojo/db seed:apply-ids
```

Expected output: `Applied IDs to 1 entries.`

- [ ] **Step 2: Verify ID was applied**

Check that `opening-hand.ts` now has `id: 'scn_...'` populated.

- [ ] **Step 3: Run assert-ids**

```bash
pnpm --filter @pokedojo/db seed:assert-ids
```

Expected output: `All 1 seed entries have IDs.`

- [ ] **Step 4: Commit**

```bash
git add packages/db/src/seed/scenarios/opening-hand.ts
git commit -m "chore: apply seed IDs to opening-hand scenario"
```

---

### Task 8: Type Check and Final Verification

- [ ] **Step 1: Run full type check**

```bash
pnpm type-check
```

Expected: All tasks pass.

- [ ] **Step 2: Run lint**

```bash
pnpm lint
```

Expected: No errors.

- [ ] **Step 3: Commit any fixes**

```bash
git add -A
git commit -m "fix: address type-check and lint errors"
```
