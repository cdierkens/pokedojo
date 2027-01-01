---
title: Route ingest and web imports through package boundaries
status: active
date: 2027-01-01
Supersedes: docs/specs/2027-01-01-package-boundaries-review-3.md
---

# Route ingest and web imports through package boundaries

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/624
- Plan: `docs/plans/2027-01-01-package-boundaries.md`
- Review: `docs/reports/review-change-624-round-1.report.json` (partial/revise, findings F1 through F7 accepted as fixes), `docs/reports/review-change-624-round-2.report.json` (partial/revise, findings F1 and F2 accepted as fixes: TS import-equals visitor coverage and module header JSDoc ordering), `docs/reports/review-change-624-round-3.report.json` (fail/escalate per fix-loop cap, low finding F1: active scripts/*.mts files bypass boundary lint and typecheck; human authorized review-3 fix cycle), and `docs/reports/review-change-624-round-4.report.json` (partial/revise, low finding F1: apps/ingest/tsconfig.build.json emits non-.test.ts test-only helpers/mocks/E2E scripts into dist). Human authorized the config-only review-4 build-exclusion fix cycle on 2027-01-01.
- Glossary and ADRs: no glossary terms or ADRs added or rewritten. ADR 0011 stays unchanged; `apps/ingest/src/bigquery/raw-items.ts` remains as a re-export shim so its path still resolves.

## Change summary

Route all cross-workspace imports through public package entrypoints and declared package subpaths. Add the missing `BatchLoaderLive` export to `@pokedojo/ingest-framework` and switch all 42 deep framework imports in `apps/ingest` to the package root. Move `meta-analysis.ts` into `@pokedojo/logic` behind a declared `./meta-analysis` subpath, move pure glossary helpers into `@pokedojo/logic` root exports, and move `raw-items.ts` into `@pokedojo/ingest-framework` root exports with an app re-export shim. Remove `@pokedojo/ingest-framework` from `apps/web`, export `@pokedojo/ui/globals.css` with the root UI export preserved, expose only the transcript modules scripts use as named `@pokedojo/ingest` subpaths, and add a tested `workspace-boundaries` ESLint rule. Update the existing logic subpath lint restriction so only `@pokedojo/logic/meta-analysis` is allowed. Update the indexed agent-patterns docs.

## Code touchpoints

### 1. Ingest framework root exports and app imports

- `packages/ingest-framework/src/index.ts`:
  - Change `export { BatchLoader } from "./batch-loader.js";` to `export { BatchLoader, BatchLoaderLive } from "./batch-loader.js";`.
  - Add root re-exports for the moved raw-items module:
    - values: `compactRawItemsStatement`, `latestRawItems`, `RAW_ITEM_IDENTITY`, `rawItemsDuplicateReportQuery`, `rawItemsTableFromEnv`, `tableRef`
    - types: `RawItemsRelation`, `RawItemsSlice`, `RawItemsTable`
- `packages/ingest-framework/package.json`: add `"exports": { ".": "./src/index.ts" }` after `types`. Keep existing `main` and `types`.
- Move `apps/ingest/src/bigquery/raw-items.ts` to `packages/ingest-framework/src/raw-items.ts` unchanged. Move `apps/ingest/src/bigquery/raw-items.test.ts` to `packages/ingest-framework/src/raw-items.test.ts`; update its import to `./raw-items.js` stays valid.
- Add `apps/ingest/src/bigquery/raw-items.ts` as a re-export shim that re-exports the same values and types from `@pokedojo/ingest-framework` listed above.
- `apps/ingest/src`: replace every import specifier matching `@pokedojo/ingest-framework/src/<file>.js` with `@pokedojo/ingest-framework`. This covers 42 lines across 25 files: 41 non-test lines across 24 files plus `apps/ingest/src/sources/registry.test.ts:1`. Keep imported symbol names and `import type` qualifiers unchanged.

### 2. Shared meta and glossary helpers

- Move `apps/ingest/src/scripts/meta-analysis.ts` to `packages/logic/src/meta-analysis.ts` unchanged, and move `apps/ingest/src/scripts/meta-analysis.test.ts` to `packages/logic/src/meta-analysis.test.ts`.
- `packages/logic/package.json`: keep `".": "./src/index.ts"` and add `"./meta-analysis": "./src/meta-analysis.ts"` in `exports`. Do not export meta-analysis from `packages/logic/src/index.ts`.
- Update meta-analysis consumers to `@pokedojo/logic/meta-analysis`:
  - `apps/ingest/src/scripts/analyze-meta-for-katas.ts`: type import and value import from `@pokedojo/logic/meta-analysis`.
  - `scripts/lib/meta-bq.ts`: `import type { Decklist } from "@pokedojo/logic/meta-analysis";`.
  - `scripts/commands/meta.ts`: replace the `../../apps/ingest/src/scripts/meta-analysis.js` import block specifier with `@pokedojo/logic/meta-analysis`.
- Move `apps/ingest/src/context/tcg-glossary.ts` to `packages/logic/src/tcg-glossary.ts` unchanged, and move `apps/ingest/src/context/__tests__/tcg-glossary.test.ts` to `packages/logic/src/tcg-glossary.test.ts` with its import changed to `./tcg-glossary.js`.
- Move `apps/ingest/src/context/glossary-hygiene.ts` to `packages/logic/src/glossary-hygiene.ts` unchanged.
- Add new `packages/logic/src/glossary-hygiene.test.ts` with the assertions in Test cases below.
- `packages/logic/src/index.ts`: add `export * from "./glossary-hygiene.js";` and `export * from "./tcg-glossary.js";`.
- Update glossary helper consumers to `@pokedojo/logic`:
  - `apps/ingest/src/context/context-resolver.ts`: `TCG_GLOSSARY` from `@pokedojo/logic`.
  - `apps/ingest/src/context/format-context.ts`: type `GlossaryEntry` and value `formatGlossaryForContext` from `@pokedojo/logic`.
  - `apps/ingest/src/transform/glossary-refiner/publish.ts`: `isRetiredGlossaryTerm`, `normalizeGlossaryKey` from `@pokedojo/logic`.
  - `apps/ingest/src/context/__tests__/format-context.test.ts`: `TCG_GLOSSARY` from `@pokedojo/logic`.
  - `scripts/lib/glossary-firestore-verify.ts`: `isRetiredGlossaryTerm` from `@pokedojo/logic`.
  - `scripts/lib/glossary-seed.ts`: `isRetiredGlossaryTerm`, `TCG_GLOSSARY` from `@pokedojo/logic`.
  - `scripts/lib/glossary-seed.test.ts`: `TCG_GLOSSARY` from `@pokedojo/logic`.

### 3. Scripts public imports, manifests, and lockfile

- Move `apps/ingest/src/bigquery/raw-items.ts` implementation as above; update `scripts/lib/meta-bq.ts` to import `latestRawItems`, `rawItemsTableFromEnv` from `@pokedojo/ingest-framework`.
- `apps/ingest/package.json`: add `"exports"` with exactly these named subpaths:
  - `"./bigquery/client": "./src/bigquery/client.ts"`
  - `"./bigquery/ingest": "./src/bigquery/ingest.ts"`
  - `"./bigquery/schema": "./src/bigquery/schema.ts"`
  - `"./youtube": "./src/youtube/index.ts"`
  - `"./youtube/transcript-backfill": "./src/youtube/transcript-backfill.ts"`
  Do not add a `"."` export or wildcard.
- `scripts/package.json`: add `"@pokedojo/ingest": "workspace:*"` to `dependencies`.
- `apps/web/package.json`: remove `"@pokedojo/ingest-framework": "workspace:*"` from `dependencies`.
- Refresh `pnpm-lock.yaml` with repository-pinned pnpm 9.15.9; expected importer changes only: `apps/web` drops ingest-framework, `scripts` gains `@pokedojo/ingest`.
- `scripts/commands/transcripts.ts`: replace relative cross-root imports with:
  - `import type { RawItemRow } from "@pokedojo/ingest/bigquery/schema";`
  - `import { BigQueryClientLive } from "@pokedojo/ingest/bigquery/client";`
  - `import { BigQueryIngest, BigQueryIngestLive } from "@pokedojo/ingest/bigquery/ingest";`
  - `import { makeTranscriptService } from "@pokedojo/ingest/youtube";`
  - `import { type BackfillSummary, discoverMissingTranscripts, withTranscript } from "@pokedojo/ingest/youtube/transcript-backfill";`

### 4. UI CSS export

- `packages/ui/package.json`: add an `exports` map preserving root imports and adding the CSS asset:
  - `".": "./src/index.ts"`
  - `"./globals.css": "./src/globals.css"`
- `apps/web/app/root.tsx:3`: change `import "@pokedojo/ui/src/globals.css";` to `import "@pokedojo/ui/globals.css";`.
- `apps/web/.storybook/preview.tsx:3`: change `import "../../../packages/ui/src/globals.css";` to `import "@pokedojo/ui/globals.css";`.
- Leave `packages/ui/.storybook/preview.ts:3` (`import "../src/globals.css";`) unchanged because it is within the same workspace.

### 5. ESLint boundaries, logic seam, manifest edges, and Storybook coverage

- Add `packages/config/eslint-rules/workspace-boundaries-options.js` exporting:
  - `FORBIDDEN_WORKSPACE_EDGES`: `[{ from: "apps/web", to: "@pokedojo/ingest-framework" }, { from: "apps/web", to: "@pokedojo/ingest" }]`.
  - `RESTRICTED_LOGIC_IMPORTS`: `[{ pattern: "^@pokedojo/logic/(?!meta-analysis$)", message: "Import from the @pokedojo/logic root or its declared ./meta-analysis subpath. Other internal file layouts are not a public interface; add missing symbols to packages/logic/src/index.ts or declare a package export." }]`.
  - `forbiddenDependencyViolations(workspace, manifest)`: returns every edge where `edge.from === workspace` and `edge.to` is present in `manifest.dependencies`, `devDependencies`, `peerDependencies`, or `optionalDependencies`, with field names.
- `packages/config/eslint.config.js`:
  - Import `workspaceBoundaries` from `./eslint-rules/workspace-boundaries.js`, `FORBIDDEN_WORKSPACE_EDGES` and `RESTRICTED_LOGIC_IMPORTS` from `./eslint-rules/workspace-boundaries-options.js`, and `path` from `node:path`.
  - Compute `repoRoot = path.resolve(import.meta.dirname, "../..")`.
  - Register the workspace rule and enable it with `{ repoRoot, forbiddenEdges: FORBIDDEN_WORKSPACE_EDGES, restrictedImports: RESTRICTED_LOGIC_IMPORTS }`.
  - Remove the existing `no-restricted-imports` logic pattern block and remove the first `no-restricted-syntax` logic dynamic-import selector entry. Keep the remaining Effect syntax restrictions unchanged. The workspace rule takes over exact logic seam enforcement for all syntax forms.
  - Update the raw-items allowlist `files` entry from `apps/ingest/src/bigquery/raw-items.ts` to `packages/ingest-framework/src/raw-items.ts`, keeping `apps/ingest/src/bigquery/ingest.ts` and `**/*.test.ts`.
  - Remove `"**/.storybook/**"` from global ignores; keep `**/storybook-static` and other ignores.
- Update `packages/config/eslint-rules/workspace-boundaries.js`:
  - Options: `{ repoRoot: string; forbiddenEdges?: readonly { readonly from: string; readonly to: string }[]; restrictedImports?: readonly { readonly pattern: string; readonly message: string }[] }`; `repoRoot` required string; schema validates all fields.
  - Report ids: `packageDeepSrc`, `crossWorkspaceSrc`, `forbiddenEdge`, `restrictedImport`.
  - Anchor workspace resolution to `repoRoot`: normalize `context.filename` and `repoRoot` to `/` separators, compute `posix.relative(repoRoot, filename)`; if the relative path is `..`, starts with `../`, or is absolute, workspace is null. Match `^(apps\/[^/]+|packages\/[^/]+|scripts|infra)\//` on the repo-relative filename and return the workspace name plus the path within the workspace. For relative sources starting with `.`, resolve against `posix.dirname(filename)` then apply the same root-relative workspace detection; report `crossWorkspaceSrc` when the target workspace differs from the current workspace and the path within the target workspace is exactly `"src"` or starts with `"src/"`. Same-workspace relatives and other targets pass.
  - Package deep-src check: import source matching `^@pokedojo/[^/]+/src(?:/|$)` reports `packageDeepSrc`.
  - Forbidden edge check: when current workspace equals `edge.from` and source equals `edge.to` or starts with `${edge.to}/`, report `forbiddenEdge`.
  - Restricted imports check: compile each `pattern` as `RegExp` and when `.test(source)` is true report `restrictedImport` with that entry's `message`.
  - Apply source checks to `ImportDeclaration`, `ExportNamedDeclaration` with a source, `ExportAllDeclaration`, `ImportExpression` with a static literal or static template literal (no expressions), `TSImportType` with a static literal source, and `TSImportEqualsDeclaration` where `node.moduleReference.type === "TSExternalModuleReference"` using `staticSource(node.moduleReference.expression)`. This covers value and type-only `import x = require("...")` forms for package deep-src, forbidden edges, cross-workspace relative `src`, and restricted logic imports.
- Add `packages/config/eslint-rules/workspace-boundaries.test.js` using Node test + ESLint RuleTester and `tseslint.parser`, with `repoRoot` and rule options on every case and the new F1, F2, F5, F6, F7 cases below.
- Add `packages/config/eslint-rules/workspace-boundaries.manifest.test.js` using `node:test`, `node:fs`, `node:path`, and `node:url`:
  - Derive the repo root from the test file location (`packages/config/eslint-rules` is three directories below repo root).
  - Test `forbiddenDependencyViolations("apps/web", { dependencies: { "@pokedojo/ingest-framework": "workspace:*" } })` returns a violation, and a clean manifest returns `[]`.
  - Read every workspace manifest referenced by `edge.from` in `FORBIDDEN_WORKSPACE_EDGES` and assert `forbiddenDependencyViolations(edge.from, manifest)` returns `[]`, naming the workspace, dependency, and field on failure.
- packages/config already contains Node test files using node built-ins, so no `@types/node` manifest change is required.

### 6. Storybook lint inclusion

- `apps/web/tsconfig.json`: include `".storybook/**/*.ts"` and `".storybook/**/*.tsx"` alongside existing includes so the web project service covers `apps/web/.storybook/preview.tsx`, `main.ts`, and `vite.config.ts`.
- `packages/ui/tsconfig.json`: include `".storybook/**/*.ts"` so `packages/ui/.storybook/main.ts` and `preview.ts` are covered when the global Storybook ignore is removed.
- Resolve only type/lint issues exposed by these storybook files; do not alter storybook behavior or unrelated Storybook configuration.

### 7. Restore module header comments in four changed files

- `apps/ingest/src/context/context-resolver.ts`: restore the existing module header `/** Context Resolver ... */` as the first content of the file; move `import { TCG_GLOSSARY } from "@pokedojo/logic";` below the header into the existing import block (lint ordering may place it among package imports).
- `apps/ingest/src/scripts/analyze-meta-for-katas.ts`: keep `/* eslint-disable no-console */` as line 1, restore the module header `/** Meta Analysis for Kata Authoring... */` immediately after it, then keep the package and local imports below the header; the `@pokedojo/logic/meta-analysis` type/value imports belong in the import block below the JSDoc.
- `scripts/commands/transcripts.ts`: restore the module header `/** \`pnpm ops transcripts backfill\` ... */` as the first content and move the `@pokedojo/ingest/...` imports into the existing import block below it.
- `scripts/lib/meta-bq.ts`: restore the module header `/** BigQuery helpers for \`pnpm ops meta\`... */` as the first content and move the `@pokedojo/ingest-framework` and `@pokedojo/logic/meta-analysis` imports into the existing import block below it.
- Only header/import placement changes; no behavior changes.

### 8. Agent documentation updates

- `agent-patterns/adding-ingest-source.md:25`: change the example import to `import type { Source, DiscoverContext, WorkContext, WatermarkContext } from "@pokedojo/ingest-framework";`.
- `agent-patterns/architecture.md` Package Boundaries table: add hard rules that `apps/web` must not import `@pokedojo/ingest-framework` or `@pokedojo/ingest`, workspaces must not import another workspace's `src/` internals, and shared pure helpers live in package roots or declared exports. Note that `apps/ingest/src/bigquery/raw-items.ts` is a compatibility re-export of `@pokedojo/ingest-framework`'s raw-items module.
- `agent-patterns/ingest-architecture.md` key-files table: change the raw-items row path to `packages/ingest-framework/src/raw-items.ts` and note the `apps/ingest/src/bigquery/raw-items.ts` re-export shim.
- `AGENTS.md` raw-items path references: update canonical implementation path to `packages/ingest-framework/src/raw-items.ts` (re-exported by `apps/ingest/src/bigquery/raw-items.ts`) where it names the module path.

### 9. Scripts `.mts` lint and typecheck coverage

- `scripts/tsconfig.json`: change `include` to `["**/*.ts", "**/*.mts"]` and add compiler options `"allowImportingTsExtensions": true` and `"noEmit": true` alongside existing `jsx: "react-jsx"`. This covers `scripts/seed-glossary-firestore.mts`, `scripts/verify-glossary-firestore.mts`, and `scripts/send-newsletter.mts` in typecheck with no emit build change.
- `scripts/eslint.config.js`: remove `"**/*.mts"` from the `ignores` array; update the legacy comment to mention only `.js` one-offs and `classify-cards.ts`. The three `.mts` entrypoints then use the shared `@pokedojo/config/eslint` config including `workspace/workspace-boundaries`.
- Resolve any lint/type errors exposed by including the `.mts` files; if existing `.mts` files violate type/lint rules independently of the boundary rule, stop and report rather than editing unrelated script behavior.
- No new test file is required; the verification replay proves deep imports in a `.mts` script fail lint.

### 10. Ingest build test-only file exclusions

- `apps/ingest/tsconfig.build.json`: broaden `exclude` from `["node_modules", "dist", "src/**/*.test.ts"]` to include `src/**/__tests__/**`, `src/test-helpers/**`, `src/**/*.mock.ts`, and `src/scripts/test-*-e2e.ts`:
  - `"exclude": ["node_modules", "dist", "src/**/*.test.ts", "src/**/__tests__/**", "src/test-helpers/**", "src/**/*.mock.ts", "src/scripts/test-*-e2e.ts"]`
- Keep `include: ["src/**/*"]`, `outDir: "dist"`, and `rootDir: "src"` unchanged.
- No source files move and no runtime/deploy behavior changes; Dockerfile uses `pnpm deploy --prod` and `tsx src/main.ts`, not `dist`.

## Data and interface shapes

- No persisted data, schema, API route, or response shape changes.
- `@pokedojo/ingest-framework` root value exports add `BatchLoaderLive` and the raw-items values; root type exports add the raw-items types.
- `@pokedojo/ingest-framework` package `exports` declares only `.`; `@pokedojo/logic` adds `./meta-analysis`; `@pokedojo/ui` adds `.` and `./globals.css`; `@pokedojo/ingest` adds the five named transcript subpaths.
- `workspaceBoundaries` rule options: `{ repoRoot: string; forbiddenEdges?: { from: string; to: string }[]; restrictedImports?: { pattern: string; message: string }[] }`; messages report one of `packageDeepSrc`, `crossWorkspaceSrc`, `forbiddenEdge`, `restrictedImport`.
- ESLint logic seam restriction allows exactly `@pokedojo/logic` and `@pokedojo/logic/meta-analysis`; all other `@pokedojo/logic/*` paths, including nested paths under `meta-analysis`, are rejected in static, dynamic literal, dynamic template-literal, re-export, and TSImportType forms.
- `FORBIDDEN_WORKSPACE_EDGES` drives both import checks in `workspaceBoundaries` and manifest dependency checks in the config test.

## Test cases

1. **Framework root exports** in `packages/ingest-framework/src/index.test.ts`: `typeof BatchLoaderLive === "function"`, `typeof SourceMutexLive === "function"`, `typeof latestRawItems === "function"`, `typeof rawItemsTableFromEnv === "function"`, and `rawItemsTableFromEnv()` returns an object with string `dataset` and `table`. Fails before: index does not export `BatchLoaderLive` or raw-items symbols.
2. **Moved raw-items tests** in `packages/ingest-framework/src/raw-items.test.ts`: all existing raw-items assertions run unchanged under framework tests. Fails before: test path and module live under apps/ingest.
3. **Moved meta-analysis tests** in `packages/logic/src/meta-analysis.test.ts`: all existing meta-analysis assertions run unchanged under logic tests. Fails before: files live under apps/ingest.
4. **Glossary context tests** in `packages/logic/src/tcg-glossary.test.ts`: all existing TCG glossary assertions pass importing `./tcg-glossary.js`. Fails before: test lives under apps/ingest.
5. **Glossary hygiene tests** in `packages/logic/src/glossary-hygiene.test.ts`: `normalizeGlossaryKey("Boss's Orders") === "bosss-orders"`, `normalizeGlossaryKey("Boss’d") === "bossd"`, `isRetiredGlossaryId("bosss-orders") === true`, `isRetiredGlossaryTerm("Boss's Orders") === true`, and `isRetiredGlossaryTerm("gusting") === false`. Fails before: `glossary-hygiene.ts` is not under logic.
6. **Workspace boundary rule valid imports** in `packages/config/eslint-rules/workspace-boundaries.test.js`: each case passes options `{ repoRoot: "/repo", forbiddenEdges, restrictedImports }`; valid cases with no errors for:
   - `import { Source } from "@pokedojo/ingest-framework";` from `apps/ingest/src/sources/x.ts`
   - `import { x } from "@pokedojo/ingest/youtube";` from `apps/ingest/src/x.ts` (F2 valid fixture)
   - `import type { Decklist } from "@pokedojo/logic/meta-analysis";` from `scripts/lib/x.ts`
   - `import "@pokedojo/ui/globals.css";` from `apps/web/app/root.tsx`
   - `import { x } from "./sibling.js";` from `apps/ingest/src/x.ts`
   - `import { x } from "../lib/foo.js";` from `scripts/commands/x.ts`
   - `import { x } from "../src/x.js";` from `apps/web/app/root.tsx`
7. **Workspace boundary rule package deep-src** in same test file with repoRoot options: invalid with one `packageDeepSrc` error for static `@pokedojo/ingest-framework/src/source.js`, type-only `@pokedojo/ingest-framework/src/types.js`, re-export `export * from "@pokedojo/ingest-framework/src/source.js";`, and dynamic `import("@pokedojo/ingest-framework/src/source.js")`.
8. **Workspace boundary rule cross-workspace relative** in same test file with repoRoot options: invalid with one `crossWorkspaceSrc` error for `import { x } from "../../apps/ingest/src/bigquery/raw-items.js";` from `scripts/lib/meta-bq.ts`, `import "../../../packages/ui/src/globals.css";` from `apps/web/app/root.tsx`, and exact-directory imports `import { Button } from "../../../packages/ui/src";` and `import { Button } from "../../../packages/ui/src/";` from `apps/web/app/root.tsx` (F6). Valid for relative same-workspace `../src/x.js` from `apps/web/app/root.tsx`.
9. **Workspace boundary rule forbidden edges** in same test file with repoRoot options: invalid with `forbiddenEdge` for `import { Source } from "@pokedojo/ingest-framework";` and `import { x } from "@pokedojo/ingest/youtube";` from `apps/web/app/root.tsx`, including dynamic `import("@pokedojo/ingest-framework")`; valid for the same sources (`@pokedojo/ingest-framework` and `@pokedojo/ingest/youtube`) from `apps/ingest/src/x.ts` (F2).
10. **Workspace boundary rule remaining syntax nodes** in same test file with repoRoot options:
    - invalid `ExportNamedDeclaration` with source: `export { Source } from "@pokedojo/ingest-framework/src/source.js";` from `apps/ingest/src/x.ts` yields `errors: [{ messageId: "packageDeepSrc" }]`.
    - invalid `TSImportType`: `type WorkUnitType = import("@pokedojo/ingest-framework/src/types.js").WorkUnit;` from `apps/ingest/src/x.ts` yields `errors: [{ messageId: "packageDeepSrc" }]`.
    - invalid template-literal dynamic import: `const load = () => import(\`@pokedojo/ingest-framework/src/source.js\`);` from `apps/ingest/src/x.ts` yields `errors: [{ messageId: "packageDeepSrc" }]`.
    - valid `TSImportType` root: `type WorkUnitType = import("@pokedojo/ingest-framework").WorkUnit;` from `apps/ingest/src/x.ts` yields no errors.
    - valid template-literal root dynamic import: `const load = () => import(\`@pokedojo/ingest-framework\`);` from `apps/ingest/src/x.ts` yields no errors.
    - invalid restricted logic static import: `import { x } from "@pokedojo/logic/deck-audit/types.js";`, static descendant `import { x } from "@pokedojo/logic/meta-analysis/sub";`, dynamic literal `import("@pokedojo/logic/deck-audit/types.js")`, descendant dynamic literal `import("@pokedojo/logic/meta-analysis/sub")`, dynamic template ``import(`@pokedojo/logic/deck-audit/types.js`)``, descendant dynamic template ``import(`@pokedojo/logic/meta-analysis/sub`)``, `TSImportType` `type T = import("@pokedojo/logic/deck-audit/types.js").Decklist;`, and re-export `export * from "@pokedojo/logic/meta-analysis/sub";` each yield `errors: [{ messageId: "restrictedImport" }]` (F1/F7).
    - valid restricted logic imports: `import type { Decklist } from "@pokedojo/logic/meta-analysis";`, `import { x } from "@pokedojo/logic";`, `import type { ArchetypeProfile } from "@pokedojo/logic";` yield no errors.
11. **Logic seam lint config integration**: replay files under `scripts/`:
    - Create `scripts/__lint_replay_meta.ts` with `import type { Decklist } from "@pokedojo/logic/meta-analysis"; export type ReplayDecklist = Decklist;` and run `pnpm --filter @pokedojo/scripts exec eslint __lint_replay_meta.ts`; expect exit 0 and no output.
    - Create `scripts/__lint_replay_logic.ts` with:
      - `import type { Decklist } from "@pokedojo/logic/deck-audit/types.js";`
      - `import type { Decklist as ExtraDecklist } from "@pokedojo/logic/meta-analysis/extra";`
      - `export type ReplayDecklist = Decklist | ExtraDecklist;`
      - `export const loadLiteral = () => import("@pokedojo/logic/deck-audit/types.js");`
      - ``export const loadTemplate = () => import(`@pokedojo/logic/deck-audit/types.js`);``
      - `export type DeepDecklist = import("@pokedojo/logic/deck-audit/types.js").Decklist;`
      Run `pnpm --filter @pokedojo/scripts exec eslint __lint_replay_logic.ts`; expect exit 1 with five reports containing the logic seam message `"Import from the @pokedojo/logic root or its declared ./meta-analysis subpath."` for the static deck-audit import, static meta-analysis/extra import, dynamic literal, dynamic template literal, and TSImportType. Remove both replay files after the check.
12. **Lockfile and manifest checks**: `apps/web/package.json` has no `@pokedojo/ingest-framework`; `scripts/package.json` has `@pokedojo/ingest: workspace:*`; `packages/logic/package.json` has `.` and `./meta-analysis`; `packages/ui/package.json` has `.` and `./globals.css`; `apps/ingest/package.json` has exactly the five named transcript exports; `pnpm install --frozen-lockfile` exits 0; lockfile diff touches only those importer entries.
13. **Web CSS and build checks**: `apps/web/app/root.tsx` and `apps/web/.storybook/preview.tsx` each contain `import "@pokedojo/ui/globals.css";`; no import in `apps/web` references `@pokedojo/ui/src` or a relative path into `packages/ui/src`; `pnpm --filter web build` exits 0, `find apps/web/build -name '*.css' -type f -print -quit` prints a path, and `grep -Rqs -- "--brand: 48 100% 51%" apps/web/build` exits 0.
14. **Ingest deploy packaging check**: `pnpm --filter @pokedojo/ingest deploy --prod /tmp/p624-ingest-out` exits 0, `/tmp/p624-ingest-out/node_modules/@pokedojo/ingest-framework/src/index.ts` exists, and `(cd /tmp/p624-ingest-out && ./node_modules/.bin/tsx -e 'import("@pokedojo/ingest-framework").then((m) => console.log(typeof m.BatchLoaderLive, typeof m.SourceMutexLive, typeof m.latestRawItems))')` prints `function function function`.
15. **Manifest forbidden dependency enforcement** (F3) in `packages/config/eslint-rules/workspace-boundaries.manifest.test.js`: synthetic violation check plus actual manifests:
    - `forbiddenDependencyViolations("apps/web", { dependencies: { "@pokedojo/ingest-framework": "workspace:*" } })` returns one violation with edge and field `dependencies`.
    - `forbiddenDependencyViolations("apps/web", { dependencies: { "@pokedojo/logic": "workspace:*" } })` returns `[]`.
    - Actual `apps/web/package.json` has zero violations for all fields; every `edge.from` manifest has zero violations. Re-adding either forbidden dependency to `apps/web/package.json` makes `pnpm --filter @pokedojo/config test` fail through the manifest assertion; deleting the manifest test removes that guard.
16. **Storybook lint coverage** (F4):
    - `pnpm --filter web exec eslint .storybook/preview.tsx` exits 0 (file is no longer ignored).
    - `printf 'import { Source } from "@pokedojo/ingest-framework";\n' | pnpm --filter web exec eslint --stdin --stdin-filename .storybook/preview.tsx` exits 1 with `forbiddenEdge`.
    - `printf 'import "../../../packages/ui/src/globals.css";\n' | pnpm --filter web exec eslint --stdin --stdin-filename .storybook/preview.tsx` exits 1 with `crossWorkspaceSrc`.
    - `pnpm --filter web typecheck` and `pnpm --filter @pokedojo/ui typecheck` pass with `.storybook` files included in their tsconfigs; `pnpm lint` includes no `.storybook` ignored file error.
17. **TS import-equals coverage** in `packages/config/eslint-rules/workspace-boundaries.test.js`:
    - invalid `import x = require("@pokedojo/logic/deck-audit/types.js");` and `import type x = require("@pokedojo/logic/deck-audit/types.js");` from `/repo/scripts/lib/x.ts` yield `restrictedImport`.
    - invalid `import x = require("@pokedojo/ingest-framework/src/source.js");` from `/repo/apps/ingest/src/x.ts` yields `packageDeepSrc`.
    - invalid `import x = require("@pokedojo/ingest-framework");` from `/repo/apps/web/app/root.tsx` yields `forbiddenEdge`.
    - invalid `import x = require("../../../packages/ui/src/globals.css");` from `/repo/apps/web/app/root.tsx` yields `crossWorkspaceSrc`.
    - valid `import x = require("@pokedojo/ingest-framework");` from `/repo/apps/ingest/src/x.ts` yields no errors.
18. **Module header JSDoc placement**:
    - `head -n 1 apps/ingest/src/context/context-resolver.ts` is `/**` and `head -n 2` shows `Context Resolver`.
    - `head -n 1 apps/ingest/src/scripts/analyze-meta-for-katas.ts` is `/* eslint-disable no-console */`; line 2 is `/**` and line 3 contains `Meta Analysis for Kata Authoring`.
    - `head -n 1 scripts/commands/transcripts.ts` is `/**` and `head -n 2` contains `pnpm ops transcripts backfill`; `head -n 1 scripts/lib/meta-bq.ts` is `/**` and `head -n 2` contains `BigQuery helpers for`.
    - In all four files, the `@pokedojo/logic`, `@pokedojo/logic/meta-analysis`, `@pokedojo/ingest-framework`, or `@pokedojo/ingest/...` imports appear after the module header comment.
19. **Scripts `.mts` lint and typecheck coverage** (review-3 F1):
    - `scripts/tsconfig.json` includes `**/*.mts` and sets `allowImportingTsExtensions: true`, `noEmit: true`; `pnpm --filter @pokedojo/scripts typecheck` exits 0.
    - `scripts/eslint.config.js` no longer ignores `**/*.mts`; `pnpm --filter @pokedojo/scripts lint` exits 0 on existing scripts.
    - Replay: `printf 'import { x } from "../apps/ingest/src/bigquery/raw-items.js";\n' | pnpm --filter @pokedojo/scripts exec eslint --stdin --stdin-filename seed-glossary-firestore.mts` exits 1 with `crossWorkspaceSrc`; `printf 'import { x } from "@pokedojo/ingest-framework/src/raw-items.js";\n' | pnpm --filter @pokedojo/scripts exec eslint --stdin --stdin-filename seed-glossary-firestore.mts` exits 1 with `packageDeepSrc`; `printf 'import { x } from "@pokedojo/logic/deck-audit/types.js";\n' | pnpm --filter @pokedojo/scripts exec eslint --stdin --stdin-filename seed-glossary-firestore.mts` exits 1 with `restrictedImport`.
20. **Ingest build excludes test-only modules** (review-4 F1):
    - `rm -rf apps/ingest/dist && pnpm --filter @pokedojo/ingest build` exits 0.
    - `find apps/ingest/dist -type f \( -name '*.test.js' -o -name '_helpers.js' -o -name 'gemini-stubs.js' -o -name 'firestore-client.mock.js' -o -name 'test-*-e2e.js' \)` prints no paths.
    - `pnpm --filter @pokedojo/ingest exec tsc -p tsconfig.build.json --noEmit --listFilesOnly | grep -E '(__tests__|test-helpers|\.mock\.ts|test-.*-e2e\.ts|\.test\.ts)'` prints no paths.
    - Existing `pnpm --filter @pokedojo/ingest test` discovers 121 test files from src only and passes.
21. **Repo-root ancestor path cases** in `packages/config/eslint-rules/workspace-boundaries.test.js` (F5):
    - With `repoRoot: "/Users/chris/apps/pokedojo"`, filename `/Users/chris/apps/pokedojo/apps/web/app/root.tsx`, and `import { Source } from "@pokedojo/ingest-framework";` -> invalid `forbiddenEdge`.
    - With `repoRoot: "/Users/chris/apps/pokedojo"`, filename `/Users/chris/apps/pokedojo/apps/web/app/root.tsx`, and `import "../../../packages/ui/src/globals.css";` -> invalid `crossWorkspaceSrc`.
    - With `repoRoot: "/home/me/packages/mono"`, filename `/home/me/packages/mono/scripts/lib/meta-bq.ts`, and `import { x } from "../../apps/ingest/src/bigquery/raw-items.js";` -> invalid `crossWorkspaceSrc`.
    - With `repoRoot: "/tmp/scripts/mono"`, filename `/tmp/scripts/mono/apps/ingest/src/x.ts`, and `import { Source } from "@pokedojo/ingest-framework";` -> valid.

## Verification commands

Run from the ticket worktree:

- `grep -rn "@pokedojo/ingest-framework/src/" apps packages scripts infra --include='*.ts' --include='*.tsx' --include='*.js' | grep -v 'packages/config/eslint-rules/workspace-boundaries.test.js'` -> no output, exit 1.
- `grep -rnE "(import|from)[[:space:]]+['\"][^'\"]*(@pokedojo/ui/src|packages/ui/src)" apps/web` -> no output, exit 1.
- `grep -rn "../../apps/ingest/src" scripts` -> no output, exit 1.
- `grep -Fn 'import "@pokedojo/ui/globals.css";' apps/web/app/root.tsx apps/web/.storybook/preview.tsx` -> prints both matching lines.
- `pnpm install --frozen-lockfile`
- `pnpm --filter @pokedojo/config test`
- `pnpm --filter @pokedojo/ingest-framework test`
- `pnpm --filter @pokedojo/logic test`
- `pnpm --filter @pokedojo/scripts test`
- `pnpm --filter @pokedojo/scripts typecheck`
- `pnpm --filter @pokedojo/logic typecheck`
- `pnpm --filter @pokedojo/ingest typecheck`
- `pnpm --filter @pokedojo/ingest test`
- `pnpm --filter @pokedojo/ui typecheck`
- `pnpm --filter web typecheck`
- `pnpm --filter web test`
- `pnpm --filter @pokedojo/ui test`
- `pnpm --filter web build`
- `test -n "$(find apps/web/build -name '*.css' -type f -print -quit)"` -> prints a CSS path.
- `grep -Rqs -- "--brand: 48 100% 51%" apps/web/build` -> exit 0.
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- Storybook checks: `pnpm --filter web exec eslint .storybook/preview.tsx` -> exit 0; `printf 'import { Source } from "@pokedojo/ingest-framework";\n' | pnpm --filter web exec eslint --stdin --stdin-filename .storybook/preview.tsx` -> exit 1 with forbiddenEdge; `printf 'import "../../../packages/ui/src/globals.css";\n' | pnpm --filter web exec eslint --stdin --stdin-filename .storybook/preview.tsx` -> exit 1 with crossWorkspaceSrc.
- Import-equals replay: `printf 'import x = require("@pokedojo/ingest-framework/src/source.js");\n' | pnpm --filter @pokedojo/ingest exec eslint --stdin --stdin-filename src/x.ts` -> exit 1 with packageDeepSrc; `printf 'import x = require("@pokedojo/ingest-framework");\n' | pnpm --filter web exec eslint --stdin --stdin-filename app/root.tsx` -> exit 1 with forbiddenEdge.
- Module header checks: `head -n 1` on `apps/ingest/src/context/context-resolver.ts`, `scripts/commands/transcripts.ts`, and `scripts/lib/meta-bq.ts` prints a line starting `/**`; `head -n 2 apps/ingest/src/scripts/analyze-meta-for-katas.ts` prints the eslint-disable comment then a line starting `/**`. `grep -n "@pokedojo/"` on each file shows the added package import after the header line.
- Scripts `.mts` checks: `pnpm --filter @pokedojo/scripts lint` and `pnpm --filter @pokedojo/scripts typecheck` exit 0. Replay deep imports through `eslint --stdin --stdin-filename seed-glossary-firestore.mts` for `../apps/ingest/src/bigquery/raw-items.js` -> exit 1 crossWorkspaceSrc, `@pokedojo/ingest-framework/src/raw-items.js` -> exit 1 packageDeepSrc, and `@pokedojo/logic/deck-audit/types.js` -> exit 1 restrictedImport.
- Ingest build output checks: `rm -rf apps/ingest/dist && pnpm --filter @pokedojo/ingest build` -> exit 0; `find apps/ingest/dist -type f \( -name '*.test.js' -o -name '_helpers.js' -o -name 'gemini-stubs.js' -o -name 'firestore-client.mock.js' -o -name 'test-*-e2e.js' \)` -> no output; `pnpm --filter @pokedojo/ingest exec tsc -p tsconfig.build.json --noEmit --listFilesOnly | grep -E '(__tests__|test-helpers|\.mock\.ts|test-.*-e2e\.ts|\.test\.ts)'` -> no output; `pnpm --filter @pokedojo/ingest test` -> 121 test files pass.
- Logic seam replay: create `scripts/__lint_replay_meta.ts` with `import type { Decklist } from "@pokedojo/logic/meta-analysis"; export type ReplayDecklist = Decklist;`; run `pnpm --filter @pokedojo/scripts exec eslint __lint_replay_meta.ts` -> exit 0, no output. Create `scripts/__lint_replay_logic.ts` with:
  - `import type { Decklist } from "@pokedojo/logic/deck-audit/types.js";`
  - `import type { Decklist as ExtraDecklist } from "@pokedojo/logic/meta-analysis/extra";`
  - `export type ReplayDecklist = Decklist | ExtraDecklist;`
  - `export const loadLiteral = () => import("@pokedojo/logic/deck-audit/types.js");`
  - `export const loadTemplate = () => import(\`@pokedojo/logic/deck-audit/types.js\`);`
  - `export type DeepDecklist = import("@pokedojo/logic/deck-audit/types.js").Decklist;`
  Run `pnpm --filter @pokedojo/scripts exec eslint __lint_replay_logic.ts` -> exit 1 with five reports containing `"Import from the @pokedojo/logic root or its declared ./meta-analysis subpath."` (static deck-audit, static meta-analysis/extra, dynamic literal, dynamic template, TSImportType); remove both replay files.
- `rm -rf /tmp/p624-ingest-out && pnpm --filter @pokedojo/ingest deploy --prod /tmp/p624-ingest-out`
- `test -f /tmp/p624-ingest-out/node_modules/@pokedojo/ingest-framework/src/index.ts`
- `(cd /tmp/p624-ingest-out && ./node_modules/.bin/tsx -e 'import("@pokedojo/ingest-framework").then((m) => console.log(typeof m.BatchLoaderLive, typeof m.SourceMutexLive, typeof m.latestRawItems))')` -> `function function function`
- `git diff --check` -> no output.

Expected: all commands pass, existing test counts stay green plus new config/glossary/index tests, lockfile diff limited to the two importer changes, and deploy output resolves the framework root.

## Docs and generated updates

- `agent-patterns/adding-ingest-source.md`: root framework import example.
- `agent-patterns/architecture.md`: Package Boundaries hard rules for forbidden web edges, no cross-workspace `src/` imports, and package-root helper placement.
- `agent-patterns/ingest-architecture.md`: raw-items canonical path and app re-export shim note.
- `AGENTS.md`: raw-items canonical path and shim note.
- No generated files, migrations, or release notes.

## Rollback and stop points

- Each slice can be reverted independently. Revert manifests and lockfile together; revert rule/config and docs together.
- Stop and return to planning if any cross-workspace import cycle appears, if a package export cannot be resolved by TypeScript/Vite/tsx, if the UI exports map breaks existing root imports, if lint config fails to allow only `@pokedojo/logic/meta-analysis`, if added Storybook files expose unrelated pre-existing type errors beyond minimal type/lint inclusion, or if deploy output fails to resolve the framework root.
- Do not add a wildcard export, lint ignore, or app shim for a helper that can live in a package; do not re-introduce `.storybook` ignore for preview files.

## Open gaps

None. Review round 1 findings F1 through F7, review round 2 findings F1/F2, review round 3 finding F1, and review round 4 finding F1 are resolved mechanically in this revision; no behavior or data change, only scripts `.mts` lint/typecheck coverage and ingest build test-only exclusions config authorized by the human after review escalations.
