# PokeDojo Agent Guidelines

## Engineering Standards

- **SDLC is Mandatory:** Never jump straight to code. Every feature must follow the **PRD -> Spec -> Implementation** cycle.
- **Spec First:** Before writing any implementation code, you must produce a Technical Spec that defines the module interfaces and types.
- **Effect-TS is Mandatory:** All side-effects (API calls, DB writes, File system), complex state transitions, and asynchronous logic MUST use **Effect-TS**.
    - Use `Effect.gen` for pipelines.
    - Use `@effect/schema` for all data validation (replaces Zod).
    - Use `@effect/platform` for HTTP and FileSystem operations.
- **Explicit Error Handling:** No blanket `try/catch`. Every failure must be an explicit member of the `Effect<A, E, R>` type.
- **Dependency Injection:** Use Effect `Layers` and `Tags` to inject dependencies (like DB clients or API keys).
- **Pure Logic:** Keep `packages/logic` free of side effects. All data-fetching must be handled at the application layer (`apps/ingest`) using Effect.

## Conventional Commits

**All commits MUST follow Conventional Commits format:**

```
<type>(<scope>): <description>

[optional body]
```

**Types:**
- `feat` — new feature
- `fix` — bug fix
- `docs` — documentation only
- `chore` — maintenance, config, tooling
- `refactor` — code change that neither fixes a bug nor adds a feature
- `test` — adding or fixing tests
- `ci` — CI/CD configuration changes

**Scopes:** Use package or feature name (e.g., `web`, `db`, `scenario-player`, `ci`)

**Examples:**
- `feat(scenario-player): add HandViewer component`
- `fix(db): make Firestore client lazy to prevent CI crash`
- `chore: add husky pre-commit hooks`
- `ci: wire Firestore credentials for E2E tests`

**Rules:**
- Lowercase type and scope
- No period at end of description
- Scope is optional but recommended for multi-package changes

## Semantic Commits

**All commits and PR titles MUST use semantic commit prefixes.** This enables automated changelog generation and release notes.

**Required prefixes:**
- `feat:` — new feature
- `fix:` — bug fix
- `docs:` — documentation only
- `chore:` — maintenance, config, tooling
- `refactor:` — code change that neither fixes a bug nor adds a feature
- `test:` — adding or fixing tests
- `ci:` — CI/CD configuration changes

**Format:** `<type>(<scope>): <description>`

**Examples:**
- `feat(scenario-player): add HandViewer component`
- `fix(db): make Firestore client lazy to prevent CI crash`
- `chore: add husky pre-commit hooks`
- `ci: wire Firestore credentials for E2E tests`

**Red Flags:**
- Commits without a type prefix (`"updated the thing"`)
- Generic messages (`"wip"`, `"fix"`, `"changes"`)
- Starting with uppercase (`"Fix: ..."`)
- Ending with a period (`"feat: add feature."`)

**All of these mean: STOP. Rewrite the commit message with proper semantic format.**

## Version Baseline

**CRITICAL:** All code MUST target the exact versions documented in `docs/agents/version-baseline.md`. Do NOT use APIs from newer versions found in public docs.

Key versions:
- **Effect:** 3.21.2 (NOT v4)
- **React Router:** 8.3.1 (stable, replaces Remix)
- **React:** 19.2.8
- **Tailwind:** 3.4.19 (NOT v4)
- **TypeScript:** 5.9.3

## Effect 3.21.2 Best Practices

### Core Patterns
- Use `Effect.gen(function* () { ... })` for all Effect pipelines
- Every `Effect<A, E, R>` must have explicit error types — never `unknown`
- Use `yield*` to unwrap Effects inside `Effect.gen`
- Use `Effect.all([...])` for parallel execution
- Use `Effect.map`, `Effect.flatMap`, `Effect.tap` for composition outside `Effect.gen`

### Error Handling
- **NEVER** use blanket `try/catch` — map errors explicitly with `Effect.mapError` or `Effect.catchTags`
- Use `Effect.tryPromise({ try, catch })` with explicit error mapping
- Use `Effect.catchAll` only for recovery, not error suppression
- Preserve error types through the pipeline — don't squash to `Error`

### Schema Validation
- **MANDATORY:** Use `@effect/schema` for all validation — NOT Zod
- Use `Schema.decodeUnknown(schema)(raw)` which returns an `Effect` — NOT `decodeUnknownSync`
- Define schemas at module level, not inline
- Use branded types for domain concepts (Email, Positive, etc.)
- Format parse errors with `TreeFormatter.formatErrorSync`

### Dependency Injection
- Define services with `Effect.Service` or `Context.GenericTag`
- Construct dependencies with `Layer.effect` or `Layer.succeed`
- Provide layers at application boundaries — NOT inside `Effect.gen`
- Create request-scoped layers per Remix request for tenant isolation

### Platform Operations
- Use `@effect/platform` for HTTP clients, file system, and runtime
- Use `@effect/platform-node` for Node.js-specific operations (in `apps/ingest`)
- Inject platform services via Layers, not global imports

### What to Avoid (Effect)
- Don't use Effect v4 APIs — this project is on 3.21.2
- Don't use `Effect.try` without `catch` mapping
- Don't mix `Promise` and `Effect` without explicit conversion
- Don't create global singletons — always use Layers
- Don't use Zod — `@effect/schema` is mandatory

See `agent-patterns/effect-core.md`, `agent-patterns/effect-schema.md`, `agent-patterns/effect-layers.md` for detailed patterns.

## React Router v8 Best Practices

> Note: React Router v8.3.1 is the successor to Remix v2. All route/data loading uses `react-router`.

### Route Structure
- Use file-based routing in `app/routes/`
- `_index.tsx` for index routes, `$param.tsx` for dynamic segments
- Use pathless routes (`_auth/`) for layout grouping
- Export `loader`, `action`, `default`, `ErrorBoundary` as needed

### Data Loading
- Use `loader` for server-side data fetching
- Use `useLoaderData<typeof loader>()` for type-safe data access
- Use `clientLoader` for browser-only data (e.g. Firebase client SDK) — see `agent-patterns/react-router-data-loading.md`
- Fetch in parallel with `Promise.all` inside loaders

### Forms & Mutations
- Use `<Form method="post">` for mutations — NOT `fetch()`
- Use `useActionData<typeof action>()` for action results
- Use `useNavigation()` for loading states
- Validate in the action — never trust client-side validation only
- Return the data object directly, or use the data() helper to attach headers

### Error Handling
- Export `ErrorBoundary` to catch loader/action errors
- Throw `Response` with status codes for expected errors
- Use `useRouteError()` in error boundaries

### Single-Fetch
- Single-fetch is the default in v8 (and was since v7). Do NOT re-enable or disable it.
- `clientLoader` and `clientAction` run in the browser; use `clientLoader.hydrate = true` + `HydrateFallback` for client data.

### What to Avoid (React Router)
- Don't use Remix v1 patterns (`useRouteLoaderData`, etc.)
- Don't fetch data in `useEffect` — use loaders
- Don't mutate data in loaders — use actions
- Don't use the json() helper — use data()
- Don't use Next.js patterns (`getServerSideProps`, etc.)
- Don't use `@remix-run/*` imports — use `react-router` directly

See `agent-patterns/remix-routes.md`, `agent-patterns/remix-single-fetch.md`, `agent-patterns/remix-forms.md` for detailed patterns.

## Effect + React Router Integration

- Run Effect programs in React Router loaders/actions with `Effect.runPromise`
- Convert Effect errors to HTTP responses (status codes, error bodies)
- Create request-scoped Layers for DB clients, API clients
- Use `@effect/schema` for form validation in actions
- Propagate Effect error types to React Router error boundaries

See `agent-patterns/effect-remix-integration.md` for detailed patterns.

## Styling (Tailwind 3.4.19)

- Use `tailwind.config.ts` for configuration — NOT CSS-first config
- Use `@apply` for component classes — NOT `@theme` (v4 syntax)
- Use `clsx` + `tailwind-merge` for conditional classes
- Keep component-specific styles in component files

### What to Avoid (Tailwind)
- Don't use Tailwind v4 syntax (`@theme`, CSS-first config)
- Don't use arbitrary values when utility classes exist
- Don't create custom CSS when Tailwind utilities suffice

## UI Engineering — Primitive-First (Mandatory)

The #1 recurring defect is hand-rolled form controls and missing loading/empty
states (white-on-white inputs, buttons that silently do nothing while pending,
blank screens on zero results). These rules are non-negotiable. See
`docs/agents/ui-guidelines.md` for the full spec and load the `ui-engineering`
skill (`.agents/skills/ui-engineering/`) before writing any UI.

- **Never hand-roll a control.** No raw `<input>`, `<button>`, `<select>`,
  `<textarea>`, `<label>`, or `<a>`-as-button. Every control comes from
  `@pokedojo/ui` (`packages/ui`). If a primitive is missing, **add it to
  `packages/ui` first**, then use it — never build a one-off.
- **Form controls must be complete.** An `Input`/`Textarea`/`Select` sets, in one
  place: `bg-*` **and** `text-*` + `placeholder:text-*`, `border-*`, `rounded-*`,
  `focus-visible:ring-*`, `disabled:opacity-50`, and a label with hint/error slots.
  A missing `text-*` token is the white-on-white bug — never ship it.
- **Every async action shows a pending state.** Buttons use `Button isLoading`
  (spinner + disabled). Loader-backed pages render a `Skeleton`/`PageSpinner`.
  Searches show "searching…" and disable the input while pending.
- **Always render empty + error states.** Zero results → `EmptyState`. Errors →
  inline `Callout`/field error, never a silent `console.error` or blank page.
- **Semantic tokens only.** Never raw colors (`white`, `text-gray-*`, hex,
  `bg-[#...]`). Use the token system in `packages/config/tailwind.config.ts`.
- **Compose primitives.** Feature components are compositions of primitives; they
  add layout/wiring, never control styling.

## Monorepo Structure

- `apps/web` — React Router v8 application (SSR, Google Cloud Run). Reads Firestore via Effect services from `@pokedojo/db`. **Must not call BigQuery or external APIs directly.**
- `apps/ingest` — Data pipeline (Effect + Node.js). The only place that writes to BigQuery and Firestore. Sources → BQ; transformers → Firestore.
- `packages/logic` — Pure business logic and domain interfaces (NO side effects). Defines repository interfaces (e.g. `CardRepository`).
- `packages/db` — Firestore-backed implementations of the domain repositories (Effect services). This is what CLI, web, and transformers import for reads.
- `packages/types` — Effect Schemas and shared type definitions
- `packages/ui` — Shared UI components (React + Tailwind)
- `packages/config` — Shared configuration (ESLint, Tailwind, TypeScript)
- `infra` — Pulumi infrastructure (GCP)

## Data Architecture (write vs read)

- **Write side (raw):** sources in `apps/ingest/src/sources/` land raw rows in BigQuery `pokedojo_ingest.raw_items`.
- **Projection:** transformers in `apps/ingest/src/transform/` read BQ and write normalized docs to Firestore collections (`cards`, `sets`, `card_functions`, `archetype_profiles`, `glossary`, `scenarios`, `belts`, `katas`, …).
- **Read side:** everything else — CLI (`scripts/`), web loaders, downstream transformers, agent tools — consumes Firestore via Effect services from `@pokedojo/db`. **Never `new BigQuery()` in an app path.** See `agent-patterns/reading-data.md`.

## Writing to BigQuery (`raw_items`) — Non-Negotiable

Full rationale and evidence: `docs/adr/0010-bigquery-upsert-write-path.md`.

1. **Never use `loadItems` (streaming insert) in a source.** BigQuery's `insertId`
   de-duplication window is **one minute** and Google documents it as
   "best effort […] should not be relied upon as a mechanism to guarantee the
   absence of duplicates." Our sources re-run daily, so every re-run lands
   ~86,400x outside that window and *will* duplicate. Streaming insert is a
   transport, not an upsert. This is what caused the #141 Reddit and VOD
   duplicate-row incidents.
2. **Never put `runId` in `row_id`.** Row identity is
   `(source_item_id, source, content_type)` — stable across runs. `run_id` and
   `ingested_at` already carry provenance. A run-scoped `row_id` (as in
   `bigquery/schema.ts:181` and several sources) also guarantees the `insertId`
   changes every run, so dedup can never engage even inside the 1-minute window.
3. **Never call `mergeItems` with a one-element array — unless the source is
   low-volume.** Each DML `MERGE` job costs ~20s of scheduling overhead for
   ~250 slot-seconds of real work — 41,171 such jobs at 20.2s average is what
   drove ingest to ~`$335/mo`. Batch many rows per `MERGE ... USING UNNEST([...])`
   call for any source that writes more than a handful of rows per run. Sources
   measured at ~10 rows/run or fewer are exempt (see the documented allowlist in
   `packages/config/eslint.config.js`), because batching them would add shared
   mutable state and a flush lifecycle for a fraction of a cent.
4. **Never emit a discovered id twice.** De-duplicate `unit.id` in
   `discoverItems` before returning. A missing `Set` guard here multiplies every
   downstream cost — fetch, `MERGE`, and duplicate rows all scale with it.

ESLint enforces (1) absolutely, (2) repo-wide via
`ingest/no-run-id-in-row-identity`, and (3) everywhere except the low-volume
allowlist. Do not relax those entries to make a source compile; fix the source.

5. **Deduplicate discovered ids in every source.** `createWatermarkedSource`
   applies `dedupeUnits` automatically. Sources that implement `Source` directly
   must call `dedupeUnits` on their discovery output themselves — a card belongs
   to many sets, a metagame page lists an archetype twice, and a params array can
   repeat an entry. Every duplicate is another fetch and another MERGE job.

## Workflow

**The agent checks for relevant skills before any task. These are mandatory workflows, not suggestions.**

**Worktrees are mandatory for all feature work.** Never work directly on `main` or
branch in the primary checkout. Create an isolated worktree under `.worktrees/`
(gitignored) via the `using-worktrees` skill — one worktree per feature branch.
Load `using-worktrees` (project) rather than `using-git-worktrees` (superpowers).

**Always work from the latest `main`.** Create the worktree off `origin/main`
(`git fetch origin main --prune` then `git worktree add … origin/main`), never
off the current checkout's HEAD. Before and during a feature, stay synced: if
`git merge-base HEAD origin/main` is behind, rebase/merge `origin/main`. CI runs
against the PR merge commit, so a stale base surfaces every integration mismatch
as a CI failure your local checkout can't reproduce (type/API/schema drift on
`main`).

### The Basic Workflow

1. **brainstorming** — Activates before writing code. Refines rough ideas through questions, explores alternatives, presents design in sections for validation. Saves design document.

2. **using-git-worktrees** — Activates after design approval. Creates isolated workspace on new branch, runs project setup, verifies clean test baseline.

3. **writing-plans** — Activates with approved design. Breaks work into bite-sized tasks (2-5 minutes each). Every task has exact file paths, complete code, verification steps.

4. **subagent-driven-development** or **executing-plans** — Activates with plan. Dispatches fresh subagent per task with two-stage review (spec compliance, then code quality), or executes in batches with human checkpoints.

5. **test-driven-development** — Activates during implementation. Enforces RED-GREEN-REFACTOR: write failing test, watch it fail, write minimal code, watch it pass, commit. Deletes code written before tests.

6. **requesting-code-review** — Activates between tasks. Reviews against plan, reports issues by severity. Critical issues block progress.

7. **finishing-a-development-branch** — Activates when tasks complete. Verifies tests, presents options (merge/PR/keep/discard), cleans up worktree.

### Superpowers Delegation

All skills above are provided by the [superpowers](https://github.com/obra/superpowers) plugin, registered in `opencode.json`. The agent MUST invoke the `skill` tool to load them before acting.

### Custom Skills

Project-specific skills in `.agents/skills/`:
- `ui-engineering` — primitive-first UI: complete control contracts, pending/empty/error states, semantic tokens
- `iterative-ci-fix` — Never guess CI fixes; run failing commands locally until green
- `xstate-scenarios` — XState patterns for training simulator
- `remix-v3-patterns` — Remix v3 conventions
- `effect-remix-integration` — Effect + Remix wiring
- `pokedojo-workflow` — SDLC enforcement

These complement superpowers — they do not replace it.

## Domain Language

Read `CONTEXT.md` for domain terms:
- **Gym:** Learning module within The Lab
- **Jump Start:** Onboarding path using interactive Scenarios
- **The Oracle:** Ingest/data processing engine
- **The Lab:** Training hub (React Router v8 + XState)
- **The Depot:** E-commerce for Master Kits
- **Master Kits:** 60-card competitive decks
- **Uptrading:** Positive prize-exchange ratio
- **Check-Step KO:** Knocking out between turns

## ESLint: Zero-Assertion Policy

**This repo bans ALL type assertions.** The ESLint rule `@typescript-eslint/consistent-type-assertions` is set to `assertionStyle: "never"`.

### What this means:
- ❌ `as Type` — NEVER allowed
- ❌ `as unknown as Type` — NEVER allowed
- ❌ `<Type>value` — NEVER allowed
- ✅ `as const` — allowed (it's a const assertion, not a type assertion)
- ✅ XState `types: {} as { context: X; events: Y }` — allowed with targeted eslint-disable (ONLY place this is acceptable)

### How to handle data from external boundaries:
1. **Firestore documents in `packages/db`** → Use `decodeFirestoreDoc`/`decodeFirestoreDocs`/`decodeFirestoreDocOrFail` from `packages/db/src/decode.ts` (see `agent-patterns/reading-data.md`). Raw `Schema.decodeUnknownSync`/`decodeUnknownEither` calls are banned by lint outside that module.
2. **Other external responses (LLM output, blobs, non-Firestore APIs)** → Use `Schema.decodeUnknown(MySchema)(data)` inside an Effect pipeline (not the `Sync`/`Either` sync forms)
3. **MDX frontmatter** → Use shared `parseArticleFile()` / `parseGlossaryFile()` from `app/lib/frontmatter.ts`
4. **URL params** → Validate with Effect Schema or throw `Response` with status code
5. **Unknown objects** → Use a `toRecord()` helper with a single justified eslint-disable

### NEVER do this:
```typescript
// ❌ DO NOT add eslint-disable comments for type assertions
// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
const data = rawData as MyType;

// ❌ DO NOT cast at boundaries
const scenario = doc.data() as DecisionScenario;

// ❌ DO NOT hand-roll sync/Either decode for Firestore documents in packages/db
const scenario = Schema.decodeUnknownSync(DecisionScenarioSchema, { onExcessProperty: "ignore" })(doc.data());

// ✅ DO decode Firestore documents through decode.ts
const scenario = yield* decodeFirestoreDocOrFail(DecisionScenarioSchema)({ collection, docId, operation, raw: doc.data() });
```

## Turbo Tasks

Available root commands:
- `pnpm lint` — ESLint all packages (with `--fix`)
- `pnpm typecheck` — TypeScript check all packages
- `pnpm test` — Run all unit tests (vitest)
- `pnpm build` — Build all packages
- `pnpm dev` — Start dev servers

## Reference Files

> **Start at the index, not the flat list.** Two load-by-task indexes route you to the
> right file for the task — read those first, then follow their pointers:
> - `agent-patterns/README.md` — code patterns, load by task
> - `docs/agents/README.md` — domain facts and constraints, load by task

- `docs/agents/data-sources.md` — **READ FIRST** when INGESTING data (sources, BQ writes, ad-hoc analytical queries)
- `agent-patterns/reading-data.md` — **READ FIRST** when READING data from an app path (CLI, web loader, transformer, agent tool). Enumerates every Effect service, when to use each, and the anti-patterns.
- `docs/agents/domain-grounding.md` — **READ FIRST** when code reasons about cards, game rules, legality, or gameplay (card search/classifier, deck audit, scenarios, katas). Card facts are verified against `pnpm ops cards`, never training data.
- `docs/agents/version-baseline.md` — Exact dependency versions
- `agent-patterns/ingest-architecture.md` — Ingest pipeline dispatch/work lifecycle
- `agent-patterns/adding-ingest-source.md` — How to add a new source to the pipeline
- `agent-patterns/effect-core.md` — Effect 3.21.2 core patterns
- `agent-patterns/effect-schema.md` — Effect Schema patterns
- `agent-patterns/effect-layers.md` — Layer/DI patterns
- `agent-patterns/remix-routes.md` — Remix route conventions
- `agent-patterns/remix-single-fetch.md` — Single-fetch patterns
- `agent-patterns/remix-forms.md` — Form/action patterns
- `agent-patterns/effect-remix-integration.md` — Effect-Remix wiring
