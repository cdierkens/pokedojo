# Card Function Search — CLI Surface + Toolbelt UI + Seed — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expose the `CardFunctionSearch` service to users and operators: a manual seed of ground-truth classifications, a CLI review loop (`pnpm ops cards --review-functions`) and search command (`pnpm ops cards --search-functions "<query>"`), and a hosted Toolbelt page at `/toolbelt/card-search`.

**Architecture:** A standalone seed script resolves card *names* → latest Standard `docId` via `CardSearch` and writes `card_functions` docs (`classifiedBy: "seed"`). The existing `pnpm ops cards` command gains two options backed by the new services. The Toolbelt page follows the `academy.glossary.tsx` GET-query + `runLoader` pattern, rendering explainable badges from `CardFunctionResult`.

**Tech Stack:** Effect 3.21.2, `@effect/cli`, React Router v7, React 19, Tailwind 3.4, `lucide-react`.

**Spec:** `docs/specs/2026-08-18-card-function-search.md` §Classification (manual seed, review surface), §UI (Toolbelt).

**Decisions locked in:**
- The seed is **manual ground truth** (hand-authored entries), not an LLM run; it resolves names → docIds at runtime to avoid hardcoding set/numbers.
- "Card detail" link: there is no dedicated card-detail route yet, so each result name links to `/toolbelt/card-search?q=<name>` (a scoped self-search that surfaces the card's full match context). A dedicated card page is out of scope.
- The `card-search` feature flag is flipped `on` in production as part of launch (Task 5).

---

### Task 1: Manual seed script

**Files:**
- Create: `scripts/seed-card-functions.ts`

- [ ] **Step 1: Write the seed script**

Create `scripts/seed-card-functions.ts`:

```typescript
/**
 * Seed the `card_functions` collection with hand-classified ground truth.
 *
 * Resolves each card name to its latest Standard docId via CardSearch, then
 * writes entries with `classifiedBy: "seed"`. The primary flag is applied to
 * the highest-strength entry.
 *
 * Run: pnpm tsx scripts/seed-card-functions.ts [--dry-run]
 */
/* eslint-disable no-console */
import type { CardFunctionEntry } from "@pokedojo/types";

import { CardSearchLive, CardSearch, getDb, type CardSearchResult } from "@pokedojo/db";
import { tokenize } from "@pokedojo/logic";

import { Effect, Layer } from "effect";

type SeedEntry = Omit<CardFunctionEntry, "primary">;

const SEED: readonly { name: string; entries: readonly SeedEntry[] }[] = [
  { name: "Crispin", entries: [
    { function: "accel", target: "energy", source: "supporter", scope: "generic", strength: 0.9, confidence: 1 },
  ] },
  { name: "Meowth ex", entries: [
    { function: "tutor", target: "supporter", source: "ability", scope: null, strength: 0.85, confidence: 1 },
  ] },
  { name: "Secret Box", entries: [
    { function: "tutor", target: "trainer", source: "item", scope: null, strength: 0.9, confidence: 1 },
  ] },
  { name: "Dark Patch", entries: [
    { function: "accel", target: "energy", source: "item", scope: "generic", strength: 0.9, confidence: 1 },
  ] },
  { name: "Glass Trumpet", entries: [
    { function: "accel", target: "energy", source: "item", scope: "generic", strength: 0.85, confidence: 1 },
  ] },
  { name: "Night Stretcher", entries: [
    { function: "recover", target: "pokemon", source: "item", scope: "to-hand", strength: 0.7, confidence: 1 },
    { function: "recover", target: "energy", source: "item", scope: "to-hand", strength: 0.6, confidence: 1 },
  ] },
  { name: "Jumbo Ice Cream", entries: [
    { function: "heal", target: "damage", source: "item", scope: "active", strength: 0.9, confidence: 1 },
  ] },
  { name: "Boss's Orders", entries: [
    { function: "gust", target: "opponent-pokemon", source: "supporter", scope: "bench", strength: 0.95, confidence: 1 },
  ] },
  { name: "Counter Catcher", entries: [
    { function: "gust", target: "opponent-pokemon", source: "item", scope: "bench", strength: 0.85, confidence: 1 },
  ] },
  { name: "Switch", entries: [
    { function: "pivot", target: "own-pokemon", source: "item", scope: "active", strength: 0.9, confidence: 1 },
  ] },
  { name: "Latias ex", entries: [
    { function: "pivot", target: "own-pokemon", source: "ability", scope: "active", strength: 0.85, confidence: 1 },
  ] },
  { name: "Budew", entries: [
    { function: "lock", target: "item", source: "attack", scope: null, strength: 0.8, confidence: 1 },
  ] },
  { name: "Iono", entries: [
    { function: "hand-disrupt", target: "opponent-hand", source: "supporter", scope: "reset", strength: 0.9, confidence: 1 },
  ] },
  { name: "Judge", entries: [
    { function: "hand-disrupt", target: "opponent-hand", source: "supporter", scope: "shuffle", strength: 0.85, confidence: 1 },
  ] },
  { name: "Enhanced Hammer", entries: [
    { function: "energy-deny", target: "opponent-energy", source: "item", scope: "discard", strength: 0.85, confidence: 1 },
  ] },
  { name: "Xerosic's Machinations", entries: [
    { function: "mill", target: "opponent-deck", source: "supporter", scope: "discard", strength: 0.8, confidence: 1 },
  ] },
  { name: "Dragapult ex", entries: [
    { function: "spread", target: "bench", source: "attack", scope: "counters", strength: 0.9, confidence: 1 },
  ] },
  { name: "Manaphy", entries: [
    { function: "protect", target: "bench", source: "ability", scope: "bench", strength: 0.85, confidence: 1 },
  ] },
  { name: "Meganium", entries: [
    { function: "ramp", target: "energy-provide", source: "ability", scope: null, strength: 0.8, confidence: 1 },
  ] },
];

function applyPrimary(entries: readonly SeedEntry[]): readonly CardFunctionEntry[] {
  let best = 0;
  for (let i = 1; i < entries.length; i++) {
    if ((entries[i]?.strength ?? 0) > (entries[best]?.strength ?? 0)) best = i;
  }
  return entries.map((e, i) => ({ ...e, primary: i === best }));
}

function latestStandard(matches: readonly CardSearchResult[]): CardSearchResult | null {
  const std = matches.filter((m) => m.regulationMark !== null && m.regulationMark >= "H");
  if (std.length === 0) return matches[0] ?? null;
  return std.reduce((best, cur) => (cur.regulationMark! > best.regulationMark! ? cur : best), std[0]!);
}

const dryRun = process.argv.includes("--dry-run");
const db = getDb();

const program = Effect.gen(function* () {
  const search = yield* CardSearch;

  for (const item of SEED) {
    const matches = yield* search.searchByTokens(tokenize(item.name), { limit: 200 });
    const exact = matches.filter((m) => m.name.toLowerCase() === item.name.toLowerCase());
    const card = latestStandard(exact.length > 0 ? exact : matches);

    if (card === null) {
      console.error(`Skipping "${item.name}": no card found`);
      continue;
    }

    const entries = applyPrimary(item.entries);
    const doc = {
      cardId: card.docId,
      entries,
      functions: [...new Set(entries.map((e) => e.function))],
      classifiedAt: new Date().toISOString(),
      classifiedBy: "seed",
    };

    if (dryRun) {
      console.log(`[dry-run] ${item.name} → ${card.docId} (${entries.length} entries)`);
      continue;
    }

    yield* Effect.tryPromise({
      catch: (e) => new Error(`Write failed for ${card.docId}: ${e instanceof Error ? e.message : String(e)}`),
      try: () => db.collection("card_functions").doc(card.docId).set(doc),
    });
    console.log(`Seeded ${item.name} → ${card.docId}`);
  }
});

program.pipe(
  Effect.provide(Layer.mergeAll(CardSearchLive)),
  Effect.catchAll((err) => Effect.sync(() => { console.error(String(err)); process.exitCode = 1; })),
  Effect.runPromise,
);
```

- [ ] **Step 2: Dry-run**

```bash
pnpm tsx scripts/seed-card-functions.ts --dry-run
```

Expected: prints `[dry-run] <name> → <DOC-ID>` for each seed entry (no Firestore writes). If a name resolves to zero cards, investigate with `pnpm ops cards <name>`.

- [ ] **Step 3: Commit**

```bash
git add scripts/seed-card-functions.ts
git commit -m "feat: add manual seed script for card_functions"
```

---

### Task 2: CLI — `--review-functions` and `--search-functions`

**Files:**
- Modify: `scripts/commands/cards.ts`

- [ ] **Step 1: Add imports**

Add to the `@pokedojo/db` import block in `scripts/commands/cards.ts`:

```typescript
import {
  CardSearch,
  CardSearchLive,
  type CardSearchResult,
  CardFunctionQueries,
  CardFunctionQueriesLayer,
  CardFunctionSearch,
  CardFunctionSearchLive,
  CardFunctionQueryParserLive,
  EmbeddingIndexLive,
  VertexAiLive,
  LOW_CONFIDENCE_THRESHOLD,
  type CardFunctionQueries as CardFunctionQueriesType,
  type CardFunctionSearch as CardFunctionSearchType,
} from "@pokedojo/db";
```

Note: `LOW_CONFIDENCE_THRESHOLD` is exported from `@pokedojo/types`, not `@pokedojo/db`. Add a separate import:

```typescript
import { LOW_CONFIDENCE_THRESHOLD } from "@pokedojo/types";
```

And add `ArchetypeProfileQueriesLayer` to the db import for the search layer.

- [ ] **Step 2: Add the layer**

Replace the `CardsLayer` constant:

```typescript
const CardsLayer = Layer.mergeAll(
  CardSearchLive,
  CardFunctionQueriesLayer,
  CardFunctionSearchLive,
  CardFunctionQueryParserLive,
  EmbeddingIndexLive,
  VertexAiLive,
  ArchetypeProfileQueriesLayer,
);
```

- [ ] **Step 3: Add the options**

Add two options next to the existing ones:

```typescript
const reviewFunctionsOption = Options.boolean("review-functions").pipe(
  Options.withDefault(false),
  Options.withDescription("List card function classifications with low-confidence tags for review"),
);

const searchFunctionsOption = Options.text("search-functions").pipe(
  Options.optional,
  Options.withDescription("Search cards by function (e.g. 'what heals a big ex')"),
);
```

Add them to the command's config object:

```typescript
export const cardsCommand = Command.make(
  "cards",
  { all: allOption, exact: exactOption, id: idOption, json: jsonOption, name: needleArg, reviewFunctions: reviewFunctionsOption, searchFunctions: searchFunctionsOption },
).pipe(...)
```

- [ ] **Step 4: Add the handler branches**

At the top of the `Effect.gen` handler (before the `--id` branch), add:

```typescript
      // --- Function review loop ----------------------------------------------
      if (reviewFunctions) {
        const queries = yield* CardFunctionQueries;
        const docs = yield* queries.listLowConfidence(LOW_CONFIDENCE_THRESHOLD, 100);
        if (docs.length === 0) {
          console.log("No low-confidence classifications to review.");
          return;
        }
        for (const doc of docs) {
          console.log(`\n${doc.cardId}`);
          for (const e of doc.entries) {
            const flag = e.confidence < LOW_CONFIDENCE_THRESHOLD ? "  [LOW CONFIDENCE]" : "";
            console.log(`  ${e.primary ? "*" : " "} ${e.function} (${e.source}) target=${e.target ?? "-"} scope=${e.scope ?? "-"} strength=${e.strength.toFixed(2)} conf=${e.confidence.toFixed(2)}${flag}`);
          }
        }
        return;
      }

      // --- Function search ---------------------------------------------------
      if (Option.isSome(searchFunctions)) {
        const search = yield* CardFunctionSearch;
        const results = yield* search.search({ text: searchFunctions.value, limit: 20 });
        if (json) {
          console.log(JSON.stringify({ query: searchFunctions.value, results }, null, 2));
          return;
        }
        if (results.length === 0) {
          console.error(`No cards matched "${searchFunctions.value}".`);
          process.exitCode = 1;
          return;
        }
        for (const r of results) {
          const badges = r.matchedEntries.map((e) => `${e.primary ? "★" : ""}${e.function}`).join(", ");
          const usage = r.matchedArchetypes.length > 0
            ? ` — in ${r.matchedArchetypes.map((a) => `${a.archetype} ${Math.round(a.inclusion * 100)}%`).join(", ")}`
            : "";
          console.log(`${r.name} (${r.cardId}) — score ${r.score.toFixed(3)}${usage}\n  ${badges}`);
        }
        return;
      }
```

- [ ] **Step 5: Typecheck + lint**

```bash
pnpm typecheck
pnpm lint
```

Expected: 0 errors. (If `CardFunctionSearchLive` reports a missing `ArchetypeProfileQueries` provider, add `ArchetypeProfileQueriesLayer` to `CardsLayer` — already included above.)

- [ ] **Step 6: Commit**

```bash
git add scripts/commands/cards.ts
git commit -m "feat(cli): add --review-functions and --search-functions to ops cards"
```

---

### Task 3: Toolbelt route — `/toolbelt/card-search`

**Files:**
- Create: `apps/web/app/routes/toolbelt.card-search.tsx`

- [ ] **Step 1: Write the route**

Create `apps/web/app/routes/toolbelt.card-search.tsx`:

```tsx
import type { LoaderFunctionArgs } from "react-router";
import { Link, useLoaderData, useSearchParams } from "react-router";
import { Search } from "lucide-react";

import {
  ArchetypeProfileQueriesLayer,
  CardFunctionQueriesLayer,
  CardFunctionQueryParserLive,
  CardFunctionSearch,
  CardFunctionSearchLive,
  CardSearchLive,
  EmbeddingIndexLive,
  VertexAiLive,
} from "@pokedojo/db";

import { Effect, Layer } from "effect";

import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";

const SearchLayer = Layer.mergeAll(
  CardFunctionSearchLive,
  CardSearchLive,
  CardFunctionQueriesLayer,
  EmbeddingIndexLive,
  CardFunctionQueryParserLive,
  VertexAiLive,
  ArchetypeProfileQueriesLayer,
);

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("card-search", request);
  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim() ?? "";

  if (q === "") return { q, results: [] };

  const program = Effect.gen(function* () {
    const search = yield* CardFunctionSearch;
    return yield* search.search({ text: q, limit: 25 });
  });

  const results = await runLoader(program.pipe(Effect.provide(SearchLayer)), {
    spanName: "loader.card-search",
  });

  return { q, results };
}

export function meta() {
  return buildMeta({
    description: "Search the Standard card pool by function — find heal, acceleration, disruption, and more.",
    title: "Card Search",
    url: `${SITE_URL}/toolbelt/card-search`,
  });
}

const SOURCE_LABEL: Record<string, string> = {
  ability: "Ability",
  attack: "Attack",
  item: "Item",
  supporter: "Supporter",
  stadium: "Stadium",
  tool: "Tool",
  pokemon: "Pokémon",
  energy: "Energy",
};

export default function CardSearchRoute() {
  const { q, results } = useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">
          <Search className="inline-block mr-2 h-7 w-7 text-brand" />
          Card Search
        </h1>
        <p className="mt-2 text-content-subtle text-lg">
          Search the card pool by function — ask for healers, accelerators, disruption, and more.
        </p>
      </div>

      <input
        key={q}
        className="w-full rounded-xl border border-border/50 bg-surface px-4 py-3 text-lg focus:border-brand focus:outline-none"
        defaultValue={q}
        onChange={(e) => {
          const value = e.target.value;
          setSearchParams((prev) => {
            if (value) prev.set("q", value);
            else prev.delete("q");
            return prev;
          }, { replace: true });
        }}
        placeholder='e.g. "what accelerates energy for three colors", "heal a big ex"'
        type="text"
      />

      {q !== "" && results.length === 0 ? (
        <p className="mt-8 text-content-subtle">No matches for &ldquo;{q}&rdquo;.</p>
      ) : null}

      <ul className="mt-8 space-y-3">
        {results.map((r) => {
          const primary = r.matchedEntries.find((e) => e.primary) ?? r.matchedEntries[0];
          const secondary = r.matchedEntries.filter((e) => e !== primary);
          return (
            <li key={r.cardId} className="rounded-xl border border-border/50 bg-surface p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Link
                    className="text-lg font-semibold hover:text-brand"
                    to={`/toolbelt/card-search?q=${encodeURIComponent(r.name)}`}
                  >
                    {r.name}
                  </Link>
                  <span className="ml-2 text-sm text-content-subtle">
                    {r.cardId} · {r.setName}
                  </span>
                </div>
                <span className="text-sm text-content-subtle">
                  score {r.score.toFixed(2)}
                </span>
              </div>

              <div className="mt-2 flex flex-wrap gap-2">
                {primary ? (
                  <span className="rounded-full bg-brand/15 px-2.5 py-0.5 text-sm font-medium text-brand">
                    ★ {primary.function}
                    {primary.target ? ` → ${primary.target}` : ""}
                    <span className="ml-1 text-brand/70">({SOURCE_LABEL[primary.source] ?? primary.source})</span>
                  </span>
                ) : null}
                {secondary.map((e, i) => (
                  <span key={`${e.function}-${i}`} className="rounded-full bg-surface-sunken px-2.5 py-0.5 text-sm text-content-subtle">
                    {e.function}
                    {e.target ? ` → ${e.target}` : ""}
                  </span>
                ))}
              </div>

              {r.matchedArchetypes.length > 0 ? (
                <p className="mt-2 text-sm text-content-subtle">
                  in {r.matchedArchetypes.map((a) => `${a.archetype} ${Math.round(a.inclusion * 100)}%`).join(", ")}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
```

- [ ] **Step 2: Typecheck + lint**

```bash
pnpm --filter web typecheck
pnpm --filter web lint
```

Expected: 0 errors.

- [ ] **Step 3: Commit**

```bash
git add apps/web/app/routes/toolbelt.card-search.tsx
git commit -m "feat(web): add card function search Toolbelt page"
```

---

### Task 4: Link the page from the Toolbelt index

**Files:**
- Modify: `apps/web/app/routes/toolbelt._index.tsx`

- [ ] **Step 1: Replace the disabled card with a Link**

In `apps/web/app/routes/toolbelt._index.tsx`, replace the disabled `<div className="rounded-xl border border-border/30 bg-surface/50 p-6 opacity-60">` "Card Search — Coming soon" card with a real `Link` (keep the same visual structure as the other cards):

```tsx
        <Link
          className="group rounded-xl border border-border/50 bg-surface p-6 hover:border-brand/50 hover:shadow-lg transition-all"
          to="/toolbelt/card-search"
        >
          <div className="flex items-center gap-3 mb-3">
            <div className="rounded-lg bg-brand/10 p-2.5">
              <Search className="h-6 w-6 text-brand" />
            </div>
            <h2 className="text-xl font-semibold group-hover:text-brand transition-colors">
              Card Search
            </h2>
          </div>
          <p className="text-content-subtle text-sm leading-relaxed">
            Search the Standard card pool by function — find healers, energy
            accelerators, disruption, and more.
          </p>
        </Link>
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/app/routes/toolbelt._index.tsx
git commit -m "feat(web): link card search from Toolbelt index"
```

---

### Task 5: Flip the `card-search` feature flag on

**Files:**
- Modify: `apps/web/app/lib/feature-flags.server.ts`

- [ ] **Step 1: Enable the flag**

Change the `"card-search"` definition:

```typescript
  "card-search": { defaultVariant: "on", disabled: false, variants: { off: false, on: true } },
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/app/lib/feature-flags.server.ts
git commit -m "feat(web): enable card-search feature flag"
```

---

### Task 6: Docs — service inventory + domain terms

**Files:**
- Modify: `agent-patterns/reading-data.md`
- Modify: `CONTEXT.md`

- [ ] **Step 1: Add the new services to the inventory table**

In `agent-patterns/reading-data.md`, add rows to the Service Inventory table (and a "Common tasks" row):

```markdown
| `CardFunctionQueries` | `@pokedojo/CardFunctionQueries` | `card_functions` | `packages/db/src/queries/card-functions.ts` | `packages/db/src/queries/card-functions-firestore.ts` |
| `CardFunctionClassifier` | `@pokedojo/CardFunctionClassifier` | `card_functions` (read/write) | `packages/db/src/queries/card-function-classifier.ts` | `packages/db/src/queries/card-function-classifier-firestore.ts` |
| `CardFunctionSearch` | `@pokedojo/CardFunctionSearch` | `cards` + `card_functions` + embeddings + `archetype_profiles` | `packages/db/src/queries/card-function-search.ts` | `packages/db/src/queries/card-function-search-live.ts` |
| `CardFunctionQueryParser` | `@pokedojo/CardFunctionQueryParser` | (LLM) | `packages/db/src/queries/card-function-parser.ts` | `packages/db/src/queries/card-function-parser-live.ts` |
| `EmbeddingIndex` | `@pokedojo/EmbeddingIndex` | GCS blob | `packages/db/src/embeddings/embedding-index.ts` | (same file) |
```

Add to "Common tasks":

```markdown
| Search cards by function ("what heals a big ex") | `CardFunctionSearch.search` |
| Look up a card's function classification | `CardFunctionQueries.getForCard` |
| Review low-confidence classifications | `CardFunctionQueries.listLowConfidence` |
```

- [ ] **Step 2: Add a domain term to CONTEXT.md**

Add a line to the domain glossary in `CONTEXT.md`:

```markdown
- **Card function:** A card's functional role as a relation `function × target × source × scope` (e.g. heal-damage-item-active), stored in the `card_functions` collection and driving the function-search Toolbelt tool.
```

- [ ] **Step 3: Commit**

```bash
git add agent-patterns/reading-data.md CONTEXT.md
git commit -m "docs: document card function search services and domain term"
```

---

### Task 7: Final verification + local E2E

- [ ] **Step 1: Typecheck + lint + tests**

```bash
pnpm typecheck
pnpm lint
pnpm test -- --run
```

Expected: 0 errors / all PASS.

- [ ] **Step 2: Local end-to-end smoke**

Run the CLI against the emulator or dev Firestore (see `local-e2e` skill for the emulator setup if needed):

```bash
pnpm ops cards --review-functions
pnpm ops cards --search-functions "what heals a big ex"
```

Expected: the review loop prints seeded cards (if any low-confidence tags exist) or "No low-confidence classifications"; the search returns cards with a function badge (e.g. a heal item) ranked above unrelated cards.

- [ ] **Step 3: Commit any remaining changes**

```bash
git add -A
git commit -m "chore: final verification for card function search UI"
```

---

## Self-review notes

- **Spec coverage:** §Classification's manual seed (`seed-card-functions.ts`) and review surface (`--review-functions`), §UI's Toolbelt page + explainable badges + usage line + card link, and the operator search command are all covered.
- **Type consistency:** `CardFunctionResult` fields (`matchedEntries`, `matchedArchetypes`, `score`, `cardId`, `setName`) match Plan C's definitions and are used identically in CLI and web. `LOW_CONFIDENCE_THRESHOLD` is imported from `@pokedojo/types` (where Plan A defined it), not from `@pokedojo/db`.
- **Known gaps (documented, not blocking):** no dedicated card-detail page (name links re-run a scoped search); `rulebox`/`subtypes` filtering remains a read-model follow-up.
- **Zero-assertion:** the `latestStandard` helper uses `!` non-null after a `.reduce` with a guaranteed non-empty array — replace with an explicit `if (std.length === 0) return ...` guard if the linter flags it; no `as` casts introduced.
