---
title: Route ingest and web imports through package boundaries
status: active
date: 2027-01-01
---

# Route ingest and web imports through package boundaries

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/624
- Worktree branch: `refactor/624-package-boundaries`
- Worktree path: `.worktrees/refactor-624-package-boundaries`
- Problem: `apps/ingest/src` reaches into `packages/ingest-framework/src` with 41 non-test deep imports across 24 files plus one test import, `apps/web/package.json` declares `@pokedojo/ingest-framework` even though the web app must not depend on it, and `scripts` reaches into `apps/ingest/src` with relative paths across package roots.
- Intended outcome: `apps/web` no longer depends on `@pokedojo/ingest-framework`; `apps/ingest` imports public package exports or declared subpaths; shared meta helpers and pure glossary helpers live behind public package modules; `scripts` uses public package APIs instead of relative `apps/ingest/src` paths; lint rules reject deep workspace `src/` imports and forbidden package edges.
- Done criteria: `apps/web/package.json` has no `@pokedojo/ingest-framework` entry; all `@pokedojo/ingest-framework/src/*` imports in `apps/ingest` are gone; no cross-workspace relative `src/` imports remain; shared meta helpers are in public package modules with tests; the new lint rule has tests and catches both violations; `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass; deploy output and runtime behavior stay intact.

## Scope and non-goals

In scope:

- Add the missing `BatchLoaderLive` root export in `packages/ingest-framework/src/index.ts` and declare its root package export.
- Replace all 42 `@pokedojo/ingest-framework/src/*.js` import lines in `apps/ingest` (41 non-test lines across 24 files plus `apps/ingest/src/sources/registry.test.ts:1`) with `@pokedojo/ingest-framework`.
- Remove `@pokedojo/ingest-framework` from `apps/web/package.json` and refresh the lockfile.
- Move shared meta helpers into public package modules: `apps/ingest/src/scripts/meta-analysis.ts` and its test move to `@pokedojo/logic` behind a declared `./meta-analysis` package export (not re-exported from the logic root because its `ArchetypeProfile` and `Decklist` type names collide with existing logic exports); `apps/ingest/src/bigquery/raw-items.ts` and its test move to `@pokedojo/ingest-framework`. Keep a thin re-export shim at `apps/ingest/src/bigquery/raw-items.ts` so existing app imports and the ADR 0011 path remain valid.
- Move pure glossary context helpers (`apps/ingest/src/context/tcg-glossary.ts` and `glossary-hygiene.ts` plus their tests where applicable) to `@pokedojo/logic` so both ingest and scripts consume them through the package root.
- Add a `./globals.css` export to `packages/ui/package.json` and switch `apps/web/app/root.tsx:3` and `apps/web/.storybook/preview.tsx:3` to `@pokedojo/ui/globals.css`, removing the existing `@pokedojo/ui/src/` deep CSS import and the cross-workspace relative CSS import.
- Add named `exports` subpaths to `apps/ingest/package.json` only for the operational transcript modules `scripts/commands/transcripts.ts` consumes (`./bigquery/client`, `./bigquery/ingest`, `./bigquery/schema`, `./youtube`, `./youtube/transcript-backfill`), add `@pokedojo/ingest` as a scripts workspace dependency, and replace that command's relative `../../apps/ingest/src/...` imports with those declared subpaths.
- Amend the existing `@pokedojo/logic/*` ESLint restriction in `packages/config/eslint.config.js` so the declared `@pokedojo/logic/meta-analysis` public subpath is allowed while all other logic deep imports stay rejected in both static `no-restricted-imports` and dynamic `ImportExpression` checks.
- Add a tested custom ESLint rule that rejects package imports containing `/src/`, cross-workspace relative imports into another workspace's `src/`, and configured forbidden package edges. Configure `apps/web` as forbidden from importing `@pokedojo/ingest-framework` and `@pokedojo/ingest`.
- Update the agent-patterns docs that still teach the old deep import or omit the enforced package boundaries.

Non-goals:

- No behavior, schema, stored-data, or query changes.
- No wholesale move of BigQuery client, BigQuery ingest writer, or YouTube transcript modules out of `apps/ingest`; only named public subpaths for the operational CLI command are exposed.
- No extraction of `apps/web/app/lib/frontmatter.ts`; `scripts/lib/glossary-seed.ts` currently imports it under `apps/web/app`, outside the `/src/` rule this ticket requires.
- No new shared helper extraction from audit finding F3 or ticket #625.
- No dependency upgrades unrelated to removing the web dependency and adding the scripts workspace edge.
- No production tag, deploy config, or feature flag.

## Behavior and systems model

Actors and triggers:

- `apps/ingest` starts under Cloud Run through `pnpm --filter @pokedojo/ingest deploy --prod` and `tsx src/main.ts`. It resolves `@pokedojo/ingest-framework` through the package `exports` root instead of internal file paths. `pnpm deploy` must still copy the framework package and its `src/index.ts` entrypoint.
- `scripts` commands (`meta`, `transcripts`, glossary seed/verify) run under `tsx` and typecheck with workspace module resolution. `meta` and glossary helpers resolve from `@pokedojo/logic`; meta SQL reads resolve from `@pokedojo/ingest-framework`; transcript wiring resolves through named `@pokedojo/ingest` subpaths, so internal app moves no longer break scripts silently.
- `apps/ingest` internal modules keep importing `./raw-items.js` through the shim, or import from the package root, while the only module that names `raw_items` in SQL moves to the framework package and the lint allowlist follows it.
- CI and local lint run each workspace's `eslint .`. The shared config loads the boundary rule and applies the same options everywhere, with file paths checked against workspace roots.
- A developer removes or re-adds cross-workspace imports. The rule reports package deep imports such as `@pokedojo/ingest-framework/src/source.js`, relative escapes such as `../../apps/ingest/src/bigquery/raw-items.js`, and any `apps/web` import of `@pokedojo/ingest-framework` or `@pokedojo/ingest`. Dynamic `import()` expressions are checked too.
- New ingest source authors follow `agent-patterns/adding-ingest-source.md`, which must show the root package import.

Failure and recovery paths:

- If the framework root is missing an export, `apps/ingest` typecheck fails before runtime. Add the missing root export rather than keeping a deep path.
- If moving `meta-analysis.ts`, glossary helpers, or `raw-items.ts` leaves a stale import, typecheck or the relevant package test fails before runtime. Update the import to the declared package root/subpath and keep the raw-items shim only for app-internal and ADR compatibility.
- If a package `exports` map blocks a required resolution, typecheck or the scripts test fails. Fix the declared subpath or the import; do not add a wildcard `./*` export.
- If `pnpm deploy --prod` omits a workspace package because dependency metadata changed, the deploy dry check fails. The existing framework and db workspace edges stay unchanged for ingest.
- If the lint rule produces false positives on internal relative imports or declared package subpaths, its RuleTester cases cover allowed forms before enabling it repo-wide.
- Removing the web dependency changes only the lockfile importer for `apps/web`; adding scripts workspace edges changes only the scripts importer. If unrelated package resolutions move, stop and inspect the lockfile diff.

## Approach and tradeoffs

Chosen approach: use package root exports and named declared exports for cross-workspace imports, move shared pure helpers into their owning packages, and enforce the seams with a custom ESLint rule.

Why it fits:

- `packages/ingest-framework/src/index.ts` already exports almost every symbol the deep imports need. Only `BatchLoaderLive` is missing, so apps/ingest can use one root specifier with minimal API surface growth.
- `packages/logic` is the pure shared package depended on by ingest, web, db, and scripts. `meta-analysis.ts` is pure ranking logic, but its exported `ArchetypeProfile` and `Decklist` interfaces collide with existing `ArchetypeProfile` (`packages/logic/src/deck-audit/types.ts:15`) and `Decklist` exports, so it is published through a declared `./meta-analysis` subpath rather than added to the root barrel. `tcg-glossary.ts` / `glossary-hygiene.ts` are pure constants and functions with no name collisions, so moving them to the root export matches the package responsibility rule.
- CSS is also a package boundary: `apps/web/app/root.tsx:3` imports `@pokedojo/ui/src/globals.css` and `apps/web/.storybook/preview.tsx:3` imports `../../../packages/ui/src/globals.css`. Declaring a `./globals.css` export in `@pokedojo/ui` keeps asset resolution through the package export map and gives the boundary rule no legitimate exception.
- `raw-items.ts` is pure SQL generation with no runtime dependency beyond environment access; moving it to `packages/ingest-framework` puts shared meta SQL behind a package root export while a thin app re-export preserves existing app imports and the ADR-cited path.
- Remaining scripts use of `apps/ingest` is operational transcript wiring, not shared domain logic. Exposing only those five named subpaths keeps the app dependency narrow and explicit instead of opening `src/*`.
- `packages/db` already uses named `exports` subpaths (`./collections`, `./newsletter-verb`, `./scoped-db`, `./seed`, `./seed/scenarios`, `./seed/types`). Mirroring that pattern for the transcript subpaths gives scripts stable public entrypoints.
- A custom rule matching existing `packages/config/eslint-rules` conventions can inspect both package specifiers and file-relative imports. `no-restricted-imports` alone cannot resolve relative imports against the importing file's workspace.
- The forbidden web edges are configuration data for the same rule, so architectural prohibitions are enforced where developers get fast feedback.

Tradeoffs and risks:

- `scripts` gains one narrow workspace dependency on `@pokedojo/ingest` for transcript operations. Moving the entire BigQuery/YouTube stack out of the app would remove it but expands this ticket into an ingest package rewrite and risks ADR churn.
- Moving raw-items adds a re-export shim in apps/ingest and requires updating the raw-items lint allowlist path plus documentation. The shim keeps existing imports and ADR links working while the canonical implementation and test live in the package.
- Moving glossary helper files updates app-internal imports and tests. Their behavior is unchanged and covered by existing tests.
- The lint rule is scoped to `/src/` deep imports and configured forbidden edges, so the existing `apps/web/app/lib/frontmatter.ts` import from scripts remains. Extracting that helper can be a follow-up.
- Cloud Run deploy packaging is the main runtime risk. Verification includes a prod deploy dry check showing the framework package and root export resolve in the deployed output, plus the existing ingest test suite.

## Decisions

- **Use the `@pokedojo/ingest-framework` root export for apps/ingest** (agent; routine and reversible): add `BatchLoaderLive` to the root index and declare root `exports`; no new subpaths on the framework package.
- **Move shared meta helpers to package modules** (required by ticket): move `meta-analysis.ts` and test to `@pokedojo/logic` behind the declared `./meta-analysis` subpath (avoiding the `ArchetypeProfile` and `Decklist` root collisions); move `raw-items.ts` and test to `@pokedojo/ingest-framework` and export from root. No wildcard exports.
- **Move pure glossary context helpers to `@pokedojo/logic`** (agent; routine and reversible): `tcg-glossary.ts` and `glossary-hygiene.ts` are pure and shared by ingest and scripts; move their tests or update imports to package root.
- **Publish CSS through `@pokedojo/ui/globals.css`** (agent; routine and reversible): add an `exports` map with both `".": "./src/index.ts"` (preserving all existing root `@pokedojo/ui` imports) and `"./globals.css": "./src/globals.css"`, and update `apps/web/app/root.tsx` and `apps/web/.storybook/preview.tsx`; keep the internal UI storybook relative import (`packages/ui/.storybook/preview.ts:3`) because it is within the same workspace.
- **Allow only the declared `@pokedojo/logic/meta-analysis` subpath in existing logic seam lint** (agent; reversible): change the static and dynamic `@pokedojo/logic/*` restriction to admit `@pokedojo/logic/meta-analysis` while continuing to reject other logic internals; verify with a passing consumer import and a failing deep-import fixture.
- **Expose only operational transcript modules as named `@pokedojo/ingest` subpaths** (agent; reversible scope decision recorded here): declare `./bigquery/client`, `./bigquery/ingest`, `./bigquery/schema`, `./youtube`, and `./youtube/transcript-backfill` in `apps/ingest/package.json`, add `@pokedojo/ingest: workspace:*` to scripts, and use them in `scripts/commands/transcripts.ts`. This is limited to CLI wiring, not shared helpers.
- **Enforce boundaries with a tested `workspace-boundaries` ESLint rule** (agent; routine and reversible): reject package imports containing `/src/`, relative imports resolving into another workspace's `src/`, and configured forbidden package edges; configure `apps/web` forbidden from `@pokedojo/ingest-framework` and `@pokedojo/ingest`.
- **Keep the `apps/web/app/lib/frontmatter.ts` import out of scope** (agent; reversible): the ticket names deep `/src/` imports and audit F2 only cites meta helpers; extracting frontmatter is a separate shared-helper change.
- **Keep the `raw-items.ts` app shim** (agent; reversible): preserves existing internal app imports and the ADR 0011 path while canonical SQL lives in the framework package.

## Rejected alternatives

- **Expose shared meta helpers as `@pokedojo/ingest` subpaths instead of moving them.** Rejected because the ticket explicitly asks shared meta helpers to live behind a public module; package modules are the cleaner ownership and avoid making the app an accidental shared library for meta logic.
- **Wildcard `"./*": "./src/*"` exports on apps/ingest.** This allows every internal path to remain importable and weakens the boundary instead of declaring public modules.
- **Move the entire BigQuery/transcript stack into packages in this ticket.** Cleaner for scripts long term but broadens the diff into ADR-cited paths and larger runtime modules; named transcript subpaths plus moved meta/glossary helpers address the ticket's evidence.
- **Use only `no-restricted-imports` regex patterns.** Package deep imports are easy to match, but relative cross-workspace imports depend on the importing file location; a custom rule handles both and is testable like existing custom rules.
- **Leave `apps/web/package.json` dependency removal to a lockfile-only edit without an import rule.** Removing the manifest entry fixes today's edge but does not stop it returning; the forbidden-edge rule covers the regression.
- **Enforce boundaries only in CI with a new script instead of ESLint.** Developers already run `pnpm lint`; adding another gate duplicates configuration and does not give editor feedback.

## Repo facts

- `apps/web/package.json:33` declares `@pokedojo/ingest-framework: workspace:*`; no file under `apps/web` imports it. `packages/db/src/queries/ingest-status.ts:10` documents that the web app must not depend on it.
- `packages/ingest-framework/src/index.ts` already exports `Source`, `WorkUnit`, context types, and the Live layers except `BatchLoaderLive`; `packages/ingest-framework/src/batch-loader.ts:37` defines `BatchLoaderLive`.
- Deep imports in `apps/ingest` total 42 lines across 25 files: 41 non-test lines across 24 files plus `apps/ingest/src/sources/registry.test.ts:1`. Examples include `main.ts:5-10`, `layers/batch-loader-dry-run.ts:1`, `orchestration/dispatch-orchestrator.ts:1`, `services/dispatcher.ts:1,3`, `services/cloud-dispatcher.ts:1`, `sources/registry.ts:1`, and 18 other source modules under `src/sources` (19 non-test files under `src/sources` including `registry.ts`, 20 including `registry.test.ts`).
- `apps/ingest/src/scripts/meta-analysis.ts` (482 lines) and `meta-analysis.test.ts` have no runtime imports outside sibling files; consumers are `apps/ingest/src/scripts/analyze-meta-for-katas.ts:18-26`, `scripts/lib/meta-bq.ts:10`, and `scripts/commands/meta.ts:30`. The module exports `ArchetypeProfile` and `Decklist`, colliding with existing exports in `packages/logic/src/deck-audit/types.ts:15` and `packages/logic/src/deck-builder/types.ts:50`, so the plan uses a declared `./meta-analysis` package subpath.
- CSS boundary imports currently exist at `apps/web/app/root.tsx:3` (`@pokedojo/ui/src/globals.css`) and `apps/web/.storybook/preview.tsx:3` (`../../../packages/ui/src/globals.css`); `packages/ui/src/globals.css` exists and `packages/ui/package.json` currently has no `exports` map. There are 52 existing root `@pokedojo/ui` imports, so the new map must include `".": "./src/index.ts"` as well as `"./globals.css": "./src/globals.css"`.
- `packages/config/eslint.config.js:47-65` already rejects `@pokedojo/logic/*` statically via `no-restricted-imports` and dynamically via `ImportExpression > Literal[value=/^@pokedojo\\u002Flogic\\u002F/]`. Publishing `@pokedojo/logic/meta-analysis` requires a scoped amendment to both checks so that only that declared subpath passes.
- `apps/ingest/src/bigquery/raw-items.ts` (167 lines) is pure SQL/table helper code; app consumers are `reader.ts`, `compact.ts`, `client.ts`, `ingest.ts`, `scripts/analyze-meta-for-katas.ts`, `scripts/run-card-normalizer.ts`, and tests; `scripts/lib/meta-bq.ts:12` imports it across package roots.
- `apps/ingest/src/context/tcg-glossary.ts` and `glossary-hygiene.ts` have no package-internal imports; consumers are context resolver/format context, glossary refiner publish, ingest context tests, and `scripts/lib/glossary-seed.ts`, `glossary-seed.test.ts`, and `glossary-firestore-verify.ts`.
- Scripts relative cross-root imports are `scripts/lib/meta-bq.ts:10,12`, `scripts/commands/meta.ts:30`, `scripts/commands/transcripts.ts:12-21`, `scripts/lib/glossary-firestore-verify.ts:7`, `scripts/lib/glossary-seed.ts:9-11`, and `scripts/lib/glossary-seed.test.ts:8`.
- `packages/db/package.json` declares exports `.`, `./collections`, `./newsletter-verb`, `./scoped-db`, `./seed`, `./seed/scenarios`, and `./seed/types`, establishing the named-subpath pattern.
- `packages/config/eslint.config.js` already loads repo-local rules from `packages/config/eslint-rules/` and has a Node test glob in `packages/config/package.json` (`node --test 'eslint-rules/*.test.js'`).
- `apps/ingest/Dockerfile:9-10` runs `pnpm install --frozen-lockfile` and `pnpm --filter @pokedojo/ingest deploy --prod /app/out`; the runner executes `./node_modules/.bin/tsx src/main.ts`.
- `agent-patterns/adding-ingest-source.md:25` still instructs source authors to import `@pokedojo/ingest-framework/src/source.js`; `agent-patterns/architecture.md` has a Package Boundaries table that must document the forbidden web edges and deep `/src/` rule.
- Worktree baseline at `origin/main` `f942d41`: clean tree, synced to latest `main` before planning.

## Planning lenses

- **Lenses:** API (triggers: package `exports` maps, workspace dependency edges, shared package module contracts, ESLint boundary rule contract).
- **Reused pieces:** `packages/ingest-framework/src/index.ts` root export list (extended with `BatchLoaderLive` and moved raw-items exports); `packages/db/package.json` explicit named subpath exports pattern (copied for logic meta-analysis and transcript subpaths); `packages/ui/package.json` new CSS asset export; `packages/logic/src/index.ts` pure module export pattern; `packages/config/eslint-rules/raw-items-access.js` and `.test.js` (rule style and RuleTester harness); `scripts/package.json` workspace dependency style.
- **Missing shared pieces:** moved `meta-analysis` behind `@pokedojo/logic/meta-analysis` (avoiding root type collisions) and glossary helpers in `@pokedojo/logic`; moved raw-items SQL in `@pokedojo/ingest-framework`; named transcript exports on `@pokedojo/ingest`; `@pokedojo/ui/globals.css` asset export; and the `workspace-boundaries` lint rule. Each maps to slices 1 to 3 with package tests, typechecks, root-import/typecheck evidence, and docs updates.

## Slices

### Slice 1: Export the ingest framework through its root entrypoint

- **Value:** `apps/ingest` stops depending on framework internals and only imports the public package API.
- **Scope:** `packages/ingest-framework/src/index.ts`, `packages/ingest-framework/package.json`, all 42 deep import lines across 25 files in `apps/ingest/src` (including `sources/registry.test.ts`), and `agent-patterns/adding-ingest-source.md` root import example.
- **Behavior and failure paths:** Root import resolves through `exports["."]` to `src/index.ts`; missing symbols become type errors instead of deep-path compile successes. Runtime layer wiring stays unchanged because the same Live functions are called.
- **Acceptance criteria:** No `@pokedojo/ingest-framework/src/` specifier remains in `apps`, `packages`, `scripts`, or `infra`; `BatchLoaderLive` is exported from the root; ingest-framework tests, ingest typecheck, and ingest tests pass; `adding-ingest-source.md` shows the root import.
- **Verification:** `grep -rn "@pokedojo/ingest-framework/src/" apps packages scripts infra` returns nothing; run `pnpm --filter @pokedojo/ingest-framework test`, `pnpm --filter @pokedojo/ingest typecheck`, and `pnpm --filter @pokedojo/ingest test`.
- **Docs updates:** `agent-patterns/adding-ingest-source.md` line 25 imports `Source`, `DiscoverContext`, `WorkContext`, `WatermarkContext` from `@pokedojo/ingest-framework`.
- **Depends on:** none.
- **Rollback or stop:** Revert slice files; stop if removing deep imports exposes a cycle or missing export beyond `BatchLoaderLive`.

### Slice 2: Move shared meta and glossary helpers into public packages and narrow scripts imports

- **Value:** Shared meta and glossary helpers live in package modules, `apps/web` loses its forbidden dependency, and scripts uses declared public imports instead of app source paths.
- **Scope:** `packages/logic/src/meta-analysis.ts` and test (moved from apps/ingest/scripts), `packages/logic/package.json` with explicit `.` and `./meta-analysis` exports, `packages/logic/src/tcg-glossary.ts`, `glossary-hygiene.ts` and applicable tests (moved from apps/ingest/context), `packages/logic/src/index.ts`; `packages/ingest-framework/src/raw-items.ts` and test (moved from apps/ingest/bigquery), root exports, and app re-export shim; `packages/ui/package.json` exports map `{".": "./src/index.ts", "./globals.css": "./src/globals.css"}`; `packages/config/eslint.config.js` raw-items allowlist and scoped `@pokedojo/logic/*` amendment for `./meta-analysis`; `apps/ingest/src/scripts/analyze-meta-for-katas.ts`, context imports, and glossary refiner publish imports; `apps/ingest/package.json` named transcript subpaths; `scripts/package.json`, `apps/web/package.json`, `pnpm-lock.yaml`; `apps/web/app/root.tsx:3`, `apps/web/.storybook/preview.tsx:3`; `scripts/commands/meta.ts`, `scripts/commands/transcripts.ts`, `scripts/lib/meta-bq.ts`, `scripts/lib/glossary-firestore-verify.ts`, `scripts/lib/glossary-seed.ts`, `scripts/lib/glossary-seed.test.ts`.
- **Behavior and failure paths:** `scripts` imports resolve through package roots/subpaths; `meta-analysis` consumers use `@pokedojo/logic/meta-analysis` so root `ArchetypeProfile` and `Decklist` types do not collide; lockfile gains the scripts workspace link and loses the web link. If a moved module leaves a stale relative path or an undeclared package subpath, typecheck fails. Removing the web dependency does not affect web runtime because no web source imports it. ADR 0011's path remains valid through the app shim; the canonical module and test live in the package. CSS imports resolve through `@pokedojo/ui/globals.css` in both web root and storybook.
- **Acceptance criteria:** `apps/web/package.json` contains no `@pokedojo/ingest-framework`; `scripts/package.json` lists `@pokedojo/ingest: workspace:*`; `packages/logic/package.json` declares `.` and `./meta-analysis`; `packages/ui/package.json` declares `.` and `./globals.css`; no `meta-analysis.ts`, `tcg-glossary.ts`, `glossary-hygiene.ts`, or canonical `raw-items.ts` remains under `apps/ingest/src` (the raw-items shim re-exports from the package); no relative `../../apps/ingest/src/` import remains in `scripts`; no `@pokedojo/ui/src/` or `packages/ui/src/` import remains in apps/web; `@pokedojo/logic/meta-analysis` passes lint while another `@pokedojo/logic/*` deep import fails; the existing `../../apps/web/app/lib/frontmatter.js` import remains as the documented exception; `pnpm install --frozen-lockfile` succeeds; scripts, logic, framework, ui, ingest, and web tests/typechecks pass.
- **Verification:** Inspect `git diff -- pnpm-lock.yaml` for only the apps/web removal and scripts addition; run `pnpm install --frozen-lockfile`; run `pnpm --filter @pokedojo/logic test`, `pnpm --filter @pokedojo/ingest-framework test`, `pnpm --filter @pokedojo/scripts test`, `pnpm --filter @pokedojo/scripts typecheck`, `pnpm --filter @pokedojo/logic typecheck`, `pnpm --filter @pokedojo/ingest typecheck`, `pnpm --filter @pokedojo/ingest test`, and `pnpm --filter web test`; run `pnpm --filter @pokedojo/scripts lint` and `pnpm --filter @pokedojo/ingest lint` to verify the `@pokedojo/logic/meta-analysis` allowance; replay a temporary import of `@pokedojo/logic/deck-audit/types.js` to confirm it still fails lint, then remove it; run `pnpm --filter web build` (or `pnpm turbo build --filter=web`) to verify the CSS export and asset pipeline; grep `@pokedojo/ui/src` and `packages/ui/src` under apps/web.
- **Docs updates:** `agent-patterns/ingest-architecture.md` key-files table notes canonical raw-items module in `packages/ingest-framework` with app re-export; `AGENTS.md` raw-items path references updated to canonical package path with shim note; raw-items lint allowlist comment in `packages/config/eslint.config.js` updated. `agent-patterns/architecture.md` package table updated in Slice 3.
- **Depends on:** Slice 1 (ingest framework root import path established).
- **Rollback or stop:** Revert slice files; stop if moving a module exposes a cycle, a hidden side effect, or pnpm cannot link the workspace dependencies.

### Slice 3: Enforce workspace package boundaries in lint and verify repo-wide

- **Value:** Future deep `src/` imports and forbidden web package edges fail locally and in CI, and all ticket gates plus deploy packaging are verified.
- **Scope:** New `packages/config/eslint-rules/workspace-boundaries.js` and `.test.js`, registration and options in `packages/config/eslint.config.js` (including the scoped logic subpath allowance), `agent-patterns/architecture.md` Package Boundaries rules, and final repo-wide verification.
- **Behavior and failure paths:** Rule reports static and type-only imports, re-exports, and dynamic `import()` expressions when they reference a package path containing `/src/`, resolve relatively into another workspace's `src/`, or match a configured forbidden edge. Relative internal imports, declared package subpaths (including `@pokedojo/ui/globals.css` and `@pokedojo/logic/meta-analysis`), and root package imports remain allowed. RuleTester covers each allowed asset/subpath case and each violation before enabling the rule.
- **Acceptance criteria:** Rule tests pass, including allowed `@pokedojo/ui/globals.css` and `@pokedojo/logic/meta-analysis` imports and rejected undeclared `@pokedojo/logic/*` paths; `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass repo-wide; an intentional temporary replay proves `@pokedojo/ingest-framework/src/source.js`, `../../apps/ingest/src/bigquery/raw-items.js`, and `apps/web` importing `@pokedojo/ingest-framework` or `@pokedojo/ingest` each produce lint errors; no existing legitimate imports are broken; `pnpm --filter @pokedojo/ingest deploy --prod` output resolves `@pokedojo/ingest-framework` and its root exports under `tsx`; architecture docs record the rules.
- **Verification:**
  - `pnpm --filter @pokedojo/config test`
  - `pnpm lint`
  - `pnpm typecheck`
  - `pnpm test`
  - `rm -rf /tmp/p624-ingest-out && pnpm --filter @pokedojo/ingest deploy --prod /tmp/p624-ingest-out`
  - Confirm `/tmp/p624-ingest-out/node_modules/@pokedojo/ingest-framework/src/index.ts` exists and run `(cd /tmp/p624-ingest-out && ./node_modules/.bin/tsx -e 'import("@pokedojo/ingest-framework").then((m) => console.log(typeof m.BatchLoaderLive, typeof m.SourceMutexLive, typeof m.latestRawItems))')`, expecting `function function function`
  - Targeted temporary lint replay files or RuleTester invalid cases for the three boundary violations, then remove replay files.
- **Docs updates:** `agent-patterns/architecture.md` Package Boundaries table records apps/web cannot import `@pokedojo/ingest-framework` or `@pokedojo/ingest`, no workspace may import another workspace's `src/` internals, and shared pure helpers belong in package roots; note the raw-items shim exception.
- **Depends on:** Slices 1 and 2 (clean baseline so the rule can be enabled without allowlists).
- **Rollback or stop:** Revert rule registration and files if false positives appear; do not add blanket ignore comments to silence real boundary crossings. Stop if deploy output does not resolve the moved helpers.

## Risks and stop points

- Cloud Run bundling/externalization: stop if `pnpm --filter @pokedojo/ingest deploy --prod` output omits the framework package, root exports do not resolve under `tsx`, or ingest tests/startup load fail.
- Lockfile churn: stop if refreshing the lockfile changes unrelated resolutions.
- Lint false positives: stop and refine the rule if it flags declared exports, internal relative imports, or config files.
- Moving shared modules changes public import paths for tests and docs. Stop if any package boundary forms a cycle or typecheck still resolves an old file.
- Existing `frontmatter.ts` cross-app import remains and should be captured as a follow-up candidate, not quietly expanded into this ticket.
- Post-release follow-up from the ticket remains required: after release run `pnpm ops` and a web build to confirm the new package boundaries work in deployed paths. Capture this in the release/follow-up report.
- Shared helper work from #625 can overlap `apps/ingest` and `apps/web`; land #624 before starting #625 to avoid overlapping import rewrites and package export changes.

## Open questions

None.
