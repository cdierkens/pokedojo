# Meta Katas — Implementation Plan

**Spec:** `docs/specs/2026-07-04-meta-katas.md`
**ADRs:** `docs/adr/0005-cookie-session-before-auth.md`, `docs/adr/0006-meta-katas-hand-authored-first.md`
**Branch:** `feat/meta-katas` (to be created)
**Status:** Pass 1 approved, Pass 2 inlined for mechanical tasks; per-task pickup for authoring

## Execution Strategy

Following repo convention (see `feat-deck-identity-radar.md`), Pass 2 is:
- **Inlined here** for mechanical tasks (session helper, seed wiring, flag flip)
- **Templated with one worked example** for the analysis script and each Kata authoring gym
- **Deferred to task pickup** for creative content (authoring the remaining questions per gym)

Rationale: 20 tasks × 50+ Kata files would be a 2000-line plan document, most of it stale before it's applied. Kata authoring is authorial judgment (writing accurate T/F statements about specific card interactions), not mechanical translation.

---

## Phase A — Cookie Session

### Task A1: Extracting `getSessionId` to a shared server module

**Files:**
- `apps/web/app/lib/dojo-session.server.ts` (new)
- `apps/web/app/lib/dojo-session.server.test.ts` (new)

**Behavior:** Move the duplicated `getSessionId` from four route files into one shared helper. New helper returns `{ sessionId, cookieHeader }` where `cookieHeader` is a `Set-Cookie` string (always present — always write the cookie to renew Max-Age).

**Pass 2 (new file):**
```typescript
// apps/web/app/lib/dojo-session.server.ts
const COOKIE_NAME = 'pokedojo-session';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DojoSession {
  cookieHeader: string;
  sessionId: string;
}

export function getOrCreateDojoSession(request: Request): DojoSession {
  const cookie = request.headers.get('cookie') ?? '';
  const match = new RegExp(`${COOKIE_NAME}=([^;]+)`).exec(cookie);
  const existing = match?.[1];
  const sessionId = existing && UUID_RE.test(existing) ? existing : crypto.randomUUID();
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const cookieHeader =
    `${COOKIE_NAME}=${sessionId}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax; HttpOnly${secure}`;
  return { cookieHeader, sessionId };
}
```

**Test:** `getOrCreateDojoSession`
- With no cookie → returns new UUID, cookieHeader includes `Max-Age=31536000`
- With valid cookie → returns existing UUID (unchanged), cookieHeader present
- With malformed cookie (non-UUID) → returns new UUID, does not crash

**Verification:**
```bash
pnpm --filter web test -- dojo-session
```

**Commit:** `feat(web): add shared dojo-session helper`

---

### Task A2: Wiring session helper into `dojo._index.tsx` (setting cookie)

**Files:** `apps/web/app/routes/dojo._index.tsx`

**Behavior:** Replace inline `getSessionId` with `getOrCreateDojoSession`. Return via `data(...)` from `react-router` with `Set-Cookie` header.

**Pass 2:**

Remove the inline `getSessionId` function at the bottom of the file (lines 62-66 approx):
```typescript
function getSessionId(request: Request): string {
  const cookie = request.headers.get('cookie') || '';
  const match = /pokedojo-session=([^;]+)/.exec(cookie);
  if (match) return match[1];
  return crypto.randomUUID();
}
```

Add import at top with other route imports:
```typescript
import { data } from 'react-router';
import { getOrCreateDojoSession } from '~/lib/dojo-session.server';
```

In `loader`, change:
```typescript
const sessionId = getSessionId(request);
```
to:
```typescript
const { cookieHeader, sessionId } = getOrCreateDojoSession(request);
```

Change the loader's final return:
```typescript
return { beltData };
```
to:
```typescript
return data({ beltData }, { headers: { 'Set-Cookie': cookieHeader } });
```

**Verification:**
```bash
pnpm --filter web typecheck
curl -I http://localhost:3000/dojo   # (in dev) — expect Set-Cookie: pokedojo-session=...
```

**Commit:** `feat(web): persist dojo session via Set-Cookie on /dojo`

---

### Task A3: Wiring session helper into remaining three Dojo routes

**Files:**
- `apps/web/app/routes/dojo.$beltSlug._index.tsx`
- `apps/web/app/routes/dojo.$beltSlug.$kataSlug.tsx`
- `apps/web/app/routes/dojo.$beltSlug.gym-leader.tsx`

**Behavior:** Same pattern as A2 for each route. Actions also need the helper (they call `saveProgress`) but do not need to write a `Set-Cookie` since the loader already did on page load. Actions just read `sessionId`.

**Pass 2 (repeat per file):**

For each of the three files:
1. Delete the trailing `getSessionId` function.
2. Add imports: `import { data } from 'react-router';` and `import { getOrCreateDojoSession } from '~/lib/dojo-session.server';`
3. In **loader**: replace `const sessionId = getSessionId(request);` with `const { cookieHeader, sessionId } = getOrCreateDojoSession(request);` — then wrap loader return in `data(..., { headers: { 'Set-Cookie': cookieHeader } })`.
4. In **action** (kata + gym-leader routes only): replace `const sessionId = getSessionId(request);` with `const { sessionId } = getOrCreateDojoSession(request);` — no header wrap needed on the action.

**Verification:**
```bash
pnpm --filter web typecheck
pnpm --filter web test
grep -R "function getSessionId" apps/web/app/routes/dojo   # should return nothing
```

**Commit:** `feat(web): persist dojo session across all belt/kata/gym-leader routes`

---

## Phase B — Meta Analysis Script

### Task B1: Verifying tournament data freshness

**Files:** none (investigation)

**Behavior:** Ad-hoc BQ query to confirm NAIC New Orleans 2026 decklists + recent online majors are in `pokedojo_ingest.raw_items`. If latest decklist row is >21 days old, kick a Limitless ingest run first via the existing dispatcher.

**Verification (ad-hoc):**
```sql
SELECT source, content_type, MAX(fetched_at) AS latest, COUNT(*) AS n
FROM `pokedojo_ingest.raw_items`
WHERE source = 'limitless' AND content_type = 'deck_list'
GROUP BY source, content_type;
```

**Outcome:** Note findings in the plan checkbox below (edit this file). If a re-ingest is needed, run it and note the run ID.

**Findings (2026-07-04):**
- Latest ingest: 2026-07-04 (today) — 1,862 decklists; last 4 days = ~9,000 decklists
- NAIC 2026 New Orleans: **1,423 decklists ingested** (matches the reddit meta report)
- Full coverage of recent tournaments: NAIC, Turin, Orlando, Utrecht, LA, Campinas, Indianapolis, Prague, Houston, Querétaro, Melbourne, Curitiba, Sevilla, Lima, San Juan, Cape Town
- BQ column names verified: use `ingested_at` (not `fetched_at`) and `published_at` (tournament date). Table: `pokemon-496719.pokedojo_ingest.raw_items`.
- Ingest re-run needed: **no**

**Column naming correction:** B2's script skeleton uses `fetched_at` — update to `ingested_at` at pickup.

**Commit:** none (investigation only)

---

### Task B2: Scaffolding `analyze-meta-for-katas.ts` script

**Files:**
- `apps/ingest/src/scripts/analyze-meta-for-katas.ts` (new)
- `apps/ingest/package.json` (add script entry)

**Behavior:** New CLI script following the pattern of `query-card-text.ts`. Accepts `--since` (default 90 days) and `--out` (default `docs/analysis/YYYY-MM-DD-meta-katas.md`). Connects BQ + Firestore. First iteration only prints connection + row counts.

**Pass 2 (new file skeleton):**
```typescript
/* eslint-disable no-console */
/**
 * Meta Analysis for Kata Authoring.
 *
 * Reads BigQuery `pokedojo_ingest.raw_items` (source=limitless, content_type=deck_list)
 * and Firestore `archetype_profiles` to produce a ranked markdown report identifying
 * universal staples, tech pieces, and archetype signatures for hand-authoring Katas.
 *
 * Usage:
 *   pnpm --filter @pokedojo/ingest analyze-meta-for-katas
 *   pnpm --filter @pokedojo/ingest analyze-meta-for-katas --since=60 --out=docs/analysis/foo.md
 */
import { BigQuery } from '@google-cloud/bigquery';
import { Firestore } from '@google-cloud/firestore';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

interface Args { out: string; since: number; }

function parseArgs(): Args {
  const args = process.argv.slice(2);
  const since = Number(args.find((a) => a.startsWith('--since='))?.slice(8) ?? 90);
  const today = new Date().toISOString().slice(0, 10);
  const defaultOut = join(process.cwd(), 'docs', 'analysis', `${today}-meta-katas.md`);
  const out = args.find((a) => a.startsWith('--out='))?.slice(6) ?? defaultOut;
  return { out, since };
}

async function main(): Promise<void> {
  const { out, since } = parseArgs();
  console.log(`📊 Analyzing meta for kata authoring (last ${since} days)...`);

  const bq = new BigQuery();
  const firestore = new Firestore();

  // B3 will replace this stub with actual staple computation
  const [rows] = await bq.query({
    query: `SELECT COUNT(*) AS n, MAX(fetched_at) AS latest
            FROM \`pokedojo_ingest.raw_items\`
            WHERE source = 'limitless' AND content_type = 'deck_list'
              AND ingested_at >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @since DAY)`,
    params: { since },
  });
  console.log(`  BQ decklists (last ${since}d): ${rows[0].n}, latest: ${rows[0].latest?.value}`);

  const profilesSnap = await firestore.collection('archetype_profiles').get();
  console.log(`  Firestore archetype_profiles: ${profilesSnap.size}`);

  console.log(`\n(scaffold only — B3-B5 will implement analysis + write to ${out})`);
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
```

**Package script addition** in `apps/ingest/package.json` (add under `"scripts"`, after `"audit-cards"`):
```json
"analyze-meta-for-katas": "tsx src/scripts/analyze-meta-for-katas.ts",
```

**Verification:**
```bash
pnpm --filter @pokedojo/ingest analyze-meta-for-katas
# Expected: prints BQ row count + Firestore archetype count, no errors
```

**Commit:** `feat(ingest): scaffold analyze-meta-for-katas script`

---

### Task B3: Computing universal staples

**Files:**
- `apps/ingest/src/scripts/analyze-meta-for-katas.ts` (extend)
- `apps/ingest/src/scripts/__tests__/analyze-meta-for-katas.test.ts` (new)

**Behavior:** Pure function `computeUniversalStaples(decklists, threshold)` returning cards appearing in ≥70% of tier-1 lists (tier-1 = top 10 archetypes by play count). Unit test with fixture decklists.

**Pass 2 shape (details at pickup):**
- Extract pure `computeUniversalStaples(decklists: Decklist[], opts: { threshold: number }): StapleEntry[]`
- Test: fixture with 10 decks, 8 running Ultra Ball → staple at threshold 0.7
- Wire into main flow: query recent decklists, group by archetype, count cards

**Verification:**
```bash
pnpm --filter @pokedojo/ingest test -- analyze-meta-for-katas
```

**Commit:** `feat(ingest): compute universal staples for meta analysis`

---

### Task B4: Computing tech pieces with cross-archetype relevance

**Files:** same as B3

**Behavior:** Pure function `computeTechPieces(decklists, archetypeProfiles)` — returns 1–2 copy, non-signature cards appearing in ≥40% of an archetype's top-32, with cross-archetype relevance score. Unit tested.

**Pass 2 shape:** defined at pickup based on actual archetype profile shape observed in B2 output.

**Commit:** `feat(ingest): identify tech pieces with cross-archetype scoring`

---

### Task B5: Rendering markdown report

**Files:** `apps/ingest/src/scripts/analyze-meta-for-katas.ts`

**Behavior:** Assemble sections (coverage summary, staples table, per-archetype signatures, tech pieces, suggested authoring priority) into markdown. Write to `--out`. **Fail loudly if latest decklist >21 days old.**

**Commit:** `feat(ingest): render meta analysis markdown report`

---

### Task B6: Running the script and committing the first report

**Files:** `docs/analysis/2026-07-04-meta-katas.md` (generated)

**Behavior:** Execute against production BQ + Firestore. Commit the generated report so authoring in Phase C has a source of truth.

```bash
pnpm --filter @pokedojo/ingest analyze-meta-for-katas
git add docs/analysis/2026-07-04-meta-katas.md
git commit -m "docs(analysis): meta report for kata authoring"
```

---

## Phase C — Seed Infrastructure + First Katas

### Task C1: Registering `belts` + `katas` seed pipelines

**Files:**
- `packages/db/src/seed/index.ts`
- `packages/db/src/seed/belts/index.ts` (new)
- `packages/db/src/seed/katas/index.ts` (new)

**Behavior:** Add barrel files for `belts` and `katas` collections. Extend `registry` to include them.

**Pass 2:**

New file `packages/db/src/seed/belts/index.ts`:
```typescript
import type { Belt } from '@pokedojo/types';

import type { SeedEntry } from '../types.js';

import { metaAwarenessBelt } from './meta-awareness.js';

export const belts: SeedEntry<Belt>[] = [
  metaAwarenessBelt,
];
```

New file `packages/db/src/seed/katas/index.ts`:
```typescript
import type { Kata } from '@pokedojo/types';

import type { SeedEntry } from '../types.js';

// Katas are re-exported from per-kata files; keep this list alphabetically sorted
// by slug for reviewability. Regenerate manually when adding a new kata.
export const katas: SeedEntry<Kata>[] = [
  // populated by tasks C3-C7
];
```

Edit `packages/db/src/seed/index.ts` (replace entire contents):
```typescript
import type { SeedEntry } from './types.js';

import { belts } from './belts/index.js';
import { katas } from './katas/index.js';
import { proReplayScenarios, scenarios } from './scenarios/index.js';

export const registry: SeedEntry<unknown>[] = [
  ...belts,
  ...katas,
  ...scenarios,
  ...proReplayScenarios,
];
```

**Verification:**
```bash
pnpm --filter @pokedojo/db typecheck
```

**Commit:** `feat(db): register belts and katas seed collections`

---

### Task C2: Seeding the `meta-awareness` belt

**Files:** `packages/db/src/seed/belts/meta-awareness.ts` (new)

**Behavior:** Single Belt document. `kataRefs` is populated in task C8 after all Katas exist (initially empty array).

**Pass 2 (new file):**
```typescript
import type { Belt } from '@pokedojo/types';

import type { SeedEntry } from '../types.js';

export const metaAwarenessBelt: SeedEntry<Belt> = {
  collection: 'belts',
  id: '', // filled by `pnpm --filter @pokedojo/db seed:apply-ids`
  data: {
    slug: 'meta-awareness',
    name: 'Meta Awareness',
    description:
      'Rules fundamentals and current-format literacy: which cards define the top decks, which tech pieces threaten them, and which interactions decide games.',
    order: 100,
    kataRefs: [], // populated in task C8 after all katas exist
    requiredGraduations: 40, // 40 of 50 katas required to unlock any future gym leader
    // gymLeaderSlug omitted intentionally — no gym leader in first slice
  },
};
```

**Verification:**
```bash
pnpm --filter @pokedojo/db seed:apply-ids   # fills in id
pnpm --filter @pokedojo/db typecheck
```

**Commit:** `feat(db): seed meta-awareness belt`

---

### Task C3: Authoring Rules — Damage vs Effects Katas (10)

**Files:** `packages/db/src/seed/katas/rules-damage-vs-effects-{01..10}.ts` (10 new files), `packages/db/src/seed/katas/index.ts` (add exports)

**Behavior:** 10 hand-authored TrueFalse Katas covering damage-vs-effect distinctions (e.g., damage counter placement is not damage; effects that "put damage counters" bypass Shaymin EX / damage-prevention abilities; between-turn damage; effects that "do damage" trigger weakness/resistance vs. "place damage counters" which don't).

**Template (use for each Kata file):**
```typescript
import type { Kata } from '@pokedojo/types';

import type { SeedEntry } from '../types.js';

export const rulesDamageVsEffects01: SeedEntry<Kata> = {
  collection: 'katas',
  id: '', // filled by seed:apply-ids
  data: {
    slug: 'rules-damage-vs-effects-01',
    beltSlug: 'meta-awareness',
    order: 1, // 1..10 for damage-vs-effects; 11..20 for prize/between-turns; etc.
    title: 'Damage vs. damage counters — basics',
    technique: 'rules',
    format: 'true-false',
    passingScore: 4,          // out of 5 shown per attempt
    questionsPerAttempt: 5,
    content: {
      questionPool: [
        {
          id: 'q1',
          statement:
            'When an attack "places 12 damage counters" on a Pokémon, that Pokémon is dealt 120 damage for the purpose of Weakness.',
          isTrue: false,
          explanation:
            'Placing damage counters is NOT dealing damage. Weakness only applies to damage that is dealt; damage counter placement bypasses it entirely.',
          cardRefs: [],
        },
        // ... 5-7 more questions in the pool; QuizPlayer shows `questionsPerAttempt` at random
      ],
    },
  },
};
```

**Authoring guidance (for pickup):**
- One `.ts` file per Kata, each with a pool of 5–7 questions
- Draw source truth from the current rulebook + specific card texts (use `pnpm --filter @pokedojo/ingest tsx src/scripts/query-card-text.ts "damage counter"` to find examples)
- Every statement must be verifiable from official rules or card text — no ambiguous rulings
- Populate `cardRefs` with TCGDex IDs when a specific card is referenced (allows UI to show card images)

**Register each file** in `packages/db/src/seed/katas/index.ts` (add to the alphabetized `katas` array).

**Verification:**
```bash
pnpm --filter @pokedojo/db seed:apply-ids
pnpm --filter @pokedojo/db typecheck
pnpm --filter @pokedojo/db test
```

**Commit:** `feat(db): seed 10 rules katas — damage vs effects`

---

### Task C4: Authoring Rules — Prize & Between-Turns Katas (10)

**Files:** `packages/db/src/seed/katas/rules-prize-and-between-turns-{01..10}.ts`, `packages/db/src/seed/katas/index.ts`

**Behavior:** 10 TrueFalse Katas covering prize-taking timing, ex/V multi-prize rules, between-turn effects order (poison → burn → abilities), when abilities trigger vs. attacks, etc.

**Template:** same shape as C3, `technique: 'rules'`, `order: 11..20`.

**Verification / Commit:** same pattern as C3.

**Commit:** `feat(db): seed 10 rules katas — prize and between-turns`

---

### Task C5: Authoring Meta Katas — Universal Staples (10)

**Files:** `packages/db/src/seed/katas/meta-staple-{01..10}.ts`, `packages/db/src/seed/katas/index.ts`

**Depends on:** B6 (need the report to know which staples matter)

**Behavior:** 10 Quiz Katas — one per top universal staple identified by B6. Format: "What does [card] do?" or "Which of these describes [card]'s effect?" with card-text distractors (pull real card text from `cards` collection to make distractors plausible but wrong).

**Template:**
```typescript
import type { Kata } from '@pokedojo/types';

import type { SeedEntry } from '../types.js';

export const metaStaple01: SeedEntry<Kata> = {
  collection: 'katas',
  id: '',
  data: {
    slug: 'meta-staple-iono',
    beltSlug: 'meta-awareness',
    order: 21,
    title: 'Iono — what it actually does',
    technique: 'card-recall',
    format: 'quiz',
    passingScore: 3,
    questionsPerAttempt: 4,
    content: {
      questionPool: [
        {
          id: 'q1',
          question: 'What does Iono do when played?',
          choices: [
            { id: 'a', text: 'Each player shuffles their hand into their deck, then draws a card for each of their remaining Prize cards.', isCorrect: true },
            { id: 'b', text: 'Each player shuffles their hand and draws 5 cards.', isCorrect: false },
            { id: 'c', text: 'You shuffle your hand and draw 6 cards; your opponent draws 3.', isCorrect: false },
            { id: 'd', text: 'Each player discards their hand and draws 4 cards.', isCorrect: false },
          ],
          explanation: 'Iono is prize-scaling hand disruption. Its power spikes late-game when the opponent is on 1–2 prizes — often reducing them to a 1–2 card hand.',
          cardRefs: ['sv02-185'],
        },
        // ... 3-5 more questions
      ],
    },
  },
};
```

**Authoring guidance:**
- Pull real card text via `pnpm --filter @pokedojo/ingest tsx src/scripts/query-card-text.ts "shuffle their hand"` etc. to build plausible distractors
- Include a `cardRefs` entry for each question so the UI can show the card

**Commit:** `feat(db): seed 10 meta-staple katas`

---

### Task C6: Authoring Meta Katas — Tech Pieces (15)

**Files:** `packages/db/src/seed/katas/meta-tech-{01..15}.ts`, `packages/db/src/seed/katas/index.ts`

**Depends on:** B6

**Behavior:** 15 TrueFalse Katas — one per tech piece identified by B6. Format: "Does [tech] stop [threat X]?" with rulings-grade explanations. **This is the highest-value batch** — hardest to derive from card text alone, most likely to change your play in a match.

**Template:**
```typescript
import type { Kata } from '@pokedojo/types';

import type { SeedEntry } from '../types.js';

export const metaTech01: SeedEntry<Kata> = {
  collection: 'katas',
  id: '',
  data: {
    slug: 'meta-tech-shaymin-ex',
    beltSlug: 'meta-awareness',
    order: 31,
    title: 'Shaymin EX — what it stops',
    technique: 'card-text',
    format: 'true-false',
    passingScore: 5,
    questionsPerAttempt: 6,
    content: {
      questionPool: [
        {
          id: 'q1',
          statement:
            'Shaymin EX prevents damage from Iron Hands ex\'s Amp You Very Much to your benched Pokémon.',
          isTrue: true,
          explanation:
            'Shaymin EX\'s ability prevents damage done to your Benched Pokémon from your opponent\'s Pokémon ex or V. Iron Hands is an ex, and Amp You Very Much deals damage (not counter placement).',
          cardRefs: ['sv04.5-042', 'sv05-070'],
        },
        {
          id: 'q2',
          statement:
            'Shaymin EX stops Dragapult ex\'s Phantom Dive damage to your benched Pokémon.',
          isTrue: false,
          explanation:
            'Phantom Dive places damage counters — it does not deal damage. Shaymin EX only prevents damage, so Phantom Dive still puts counters on your bench.',
          cardRefs: ['sv05-070', 'sv06-092'],
        },
        // ... 4-6 more questions per tech piece
      ],
    },
  },
};
```

**Authoring guidance:**
- Each Kata targets ONE tech piece (Shaymin EX, Iron Thorns ex, Prime Catcher, Counter Catcher, Cornerstone Ogerpon, Great Tusk, Palkia V-STAR ability, Klefki, etc. — the exact list comes from B6)
- For each tech piece, write 5–7 T/F pairs across the 3–5 most common threats it may or may not interact with
- Explanations MUST cite the specific rules distinction (damage vs. counter placement, ability vs. attack, ex-only vs. all Pokémon, etc.)

**Commit:** `feat(db): seed 15 meta-tech katas`

---

### Task C7: Authoring Meta Katas — Archetype Signatures (5)

**Files:** `packages/db/src/seed/katas/meta-archetype-{01..05}.ts`, `packages/db/src/seed/katas/index.ts`

**Depends on:** B6

**Behavior:** 5 Quiz Katas — one per top-5 archetype. "Which cards define [archetype]?" or "Which of these is NOT typically in [archetype]?" — sourced from `archetype_profiles.coreCards` and the report's per-archetype signature list.

**Template (same shape as C5), one per top archetype (Dragapult, Raging Bolt, Ogerpon Meganium, N's Zoroark, Slowking Box — or whatever B6 surfaces).**

**Commit:** `feat(db): seed 5 meta-archetype katas`

---

### Task C8: Populating `meta-awareness` belt's `kataRefs`

**Files:** `packages/db/src/seed/belts/meta-awareness.ts`

**Behavior:** After all 50 Katas exist, populate `kataRefs` with all 50 kata slugs in `order`.

**Pass 2:** Edit the `kataRefs: []` line in `meta-awareness.ts` to list all 50 slugs in order. Alternatively, generate the list programmatically by iterating `packages/db/src/seed/katas/index.ts` — but hardcoding as a literal keeps the belt document self-documenting and diff-friendly.

**Commit:** `feat(db): populate meta-awareness belt kataRefs`

---

### Task C9: Running seed against production Firestore + smoke test

**Files:** none (script invocation)

**Behavior:**
```bash
pnpm --filter @pokedojo/db seed:apply-ids       # ensure all entries have ids
pnpm --filter @pokedojo/db seed:assert-ids      # verify no entry is missing id
pnpm --filter @pokedojo/ingest seed              # execute seed against configured Firestore
```

Then smoke test locally with `POKEDOJO_ENV=dev pnpm --filter web dev`:
1. Visit `/dojo` → `meta-awareness` belt appears
2. Visit `/dojo/meta-awareness` → all 50 Katas listed
3. Complete one Kata → progress persists on browser refresh (validates A1–A3)

**Commit:** none (deployment action, not code)

---

## Phase D — Ship

### Task D1: Flipping the `dojo` feature flag on for production

**Files:** `apps/web/app/lib/feature-flags.server.ts`

**Behavior:** Change `"dojo"` `defaultVariant` from `"off"` to `"on"`. Note: dev context already auto-enables (`isDevContext` returns true for localhost + dev.*).

**Pass 2:**

Edit:
```typescript
"dojo": { defaultVariant: "off", disabled: false, variants: { off: false, on: true } },
```
to:
```typescript
"dojo": { defaultVariant: "on", disabled: false, variants: { off: false, on: true } },
```

**Verification:**
```bash
pnpm --filter web test -- feature-flags
```

**Commit:** `feat(web): enable dojo feature flag for production`

---

### Task D2: End-to-end smoke test of the study loop

**Files:** none

**Behavior:** As user zero, in production:
1. Visit `/dojo` fresh (clear cookies) — verify `pokedojo-session` cookie is set
2. Complete one Kata in each of the 5 groupings (rules-damage, rules-prize, meta-staple, meta-tech, meta-archetype)
3. Close browser, reopen, revisit `/dojo/meta-awareness` — progress persists
4. Confirm success criteria from spec are met

**Commit:** none (validation)

---

## Task Order Summary

```
A1 → A2 → A3     (session helper, 1 day)
B1 → B2 → B3 → B4 → B5 → B6   (analysis script, 2 days)
C1 → C2                       (seed infra, 1 hour) — can run parallel to Phase B
C3, C4                        (evergreen rules, ~4h) — no dep on B
C5, C6, C7                    (meta content, ~6h) — dep on B6
C8 → C9                       (finalize + seed, 30min)
D1 → D2                       (flip + smoke, 30min)
```

**Total:** 20 tasks, ~4 working days for user zero (mostly authoring in Phase C).
