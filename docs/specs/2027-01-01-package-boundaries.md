---
title: Route ingest and web imports through package boundaries
status: superseded
date: 2027-01-01
---

# Route ingest and web imports through package boundaries

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/624
- Plan: `docs/plans/2027-01-01-package-boundaries.md`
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

### 5. ESLint boundaries and logic seam allowance

- `packages/config/eslint.config.js`:
  - Import `workspaceBoundaries` from `./eslint-rules/workspace-boundaries.js`.
  - Register it as a plugin rule and enable it across linted files with `forbiddenEdges` `[{ from: "apps/web", to: "@pokedojo/ingest-framework" }, { from: "apps/web", to: "@pokedojo/ingest" }]`.
  - Update the existing `no-restricted-imports` pattern for logic to `group: ["@pokedojo/logic/*", "!@pokedojo/logic/meta-analysis"]` and change the message to: `"Import from the @pokedojo/logic root or its declared ./meta-analysis subpath. Other internal file layouts are not a public interface; add missing symbols to packages/logic/src/index.ts or declare a package export."`
  - Update the existing `no-restricted-syntax` logic dynamic-import selector to `ImportExpression > Literal[value=/^@pokedojo\\u002Flogic\\u002F(?!meta-analysis$)/]` with the same updated message.
  - Update the raw-items allowlist `files` entry from `apps/ingest/src/bigquery/raw-items.ts` to `packages/ingest-framework/src/raw-items.ts`, keeping `apps/ingest/src/bigquery/ingest.ts` and `**/*.test.ts`.
- Add `packages/config/eslint-rules/workspace-boundaries.js` implementing `workspaceBoundaries`:
  - Options: `{ forbiddenEdges?: readonly { readonly from: string; readonly to: string }[] }`, default `[]`; schema validates array of objects with required string `from` and `to`.
  - Report ids: `packageDeepSrc`, `crossWorkspaceSrc`, `forbiddenEdge`.
  - Package deep-src check: any static import, type import, re-export, or dynamic import source matching `^@pokedojo/[^/]+/src(?:/|$)` reports `packageDeepSrc` with message directing to the package root or declared export.
  - Workspace resolution: derive repo-root-relative workspace (`apps/<name>`, `packages/<name>`, `scripts`, or `infra`) and relative file path from `context.filename` using `/` separators. For relative sources starting with `.`, resolve against the file's directory with posix normalization; if the resolved path is inside a different workspace and its path within that workspace begins with `src/`, report `crossWorkspaceSrc` with message directing to the package public API. Relative paths that remain in the same workspace or resolve outside another workspace's `src/` pass.
  - Forbidden edge check: for each configured edge, when the current workspace equals `edge.from` and the source equals `edge.to` or starts with `${edge.to}/`, report `forbiddenEdge` naming the edge.
  - Check `ImportDeclaration`, `ExportNamedDeclaration` with a source, `ExportAllDeclaration`, `ImportExpression` with a static literal/template source, and `TSImportType` with a static literal argument. Do not report relative internal imports, root package imports, or declared package subpaths.
- Add `packages/config/eslint-rules/workspace-boundaries.test.js` using Node test + ESLint RuleTester and `tseslint.parser`.

### 6. Agent documentation updates

- `agent-patterns/adding-ingest-source.md:25`: change the example import to `import type { Source, DiscoverContext, WorkContext, WatermarkContext } from "@pokedojo/ingest-framework";`.
- `agent-patterns/architecture.md` Package Boundaries table: add hard rules that `apps/web` must not import `@pokedojo/ingest-framework` or `@pokedojo/ingest`, workspaces must not import another workspace's `src/` internals, and shared pure helpers live in package roots or declared exports. Note that `apps/ingest/src/bigquery/raw-items.ts` is a compatibility re-export of `@pokedojo/ingest-framework`'s raw-items module.
- `agent-patterns/ingest-architecture.md` key-files table: change the raw-items row path to `packages/ingest-framework/src/raw-items.ts` and note the `apps/ingest/src/bigquery/raw-items.ts` re-export shim.
- `AGENTS.md` raw-items path references: update canonical implementation path to `packages/ingest-framework/src/raw-items.ts` (re-exported by `apps/ingest/src/bigquery/raw-items.ts`) where it names the module path.

## Data and interface shapes

- No persisted data, schema, API route, or response shape changes.
- `@pokedojo/ingest-framework` root value exports add `BatchLoaderLive` and the raw-items values; root type exports add the raw-items types.
- `@pokedojo/ingest-framework` package `exports` declares only `.`; `@pokedojo/logic` adds `./meta-analysis`; `@pokedojo/ui` adds `.` and `./globals.css`; `@pokedojo/ingest` adds the five named transcript subpaths.
- `workspaceBoundaries` rule options: `{ forbiddenEdges?: { from: string; to: string }[] }`; messages report one of `packageDeepSrc`, `crossWorkspaceSrc`, `forbiddenEdge`.
- ESLint logic seam restriction keeps the same static/dynamic ban except `@pokedojo/logic/meta-analysis` is allowed.

## Test cases

1. **Framework root exports** in `packages/ingest-framework/src/index.test.ts`: `typeof BatchLoaderLive === "function"`, `typeof SourceMutexLive === "function"`, `typeof latestRawItems === "function"`, `typeof rawItemsTableFromEnv === "function"`, and `rawItemsTableFromEnv()` returns an object with string `dataset` and `table`. Fails before: index does not export `BatchLoaderLive` or raw-items symbols.
2. **Moved raw-items tests** in `packages/ingest-framework/src/raw-items.test.ts`: all existing raw-items assertions run unchanged under framework tests. Fails before: test path and module live under apps/ingest.
3. **Moved meta-analysis tests** in `packages/logic/src/meta-analysis.test.ts`: all existing meta-analysis assertions run unchanged under logic tests. Fails before: files live under apps/ingest.
4. **Glossary context tests** in `packages/logic/src/tcg-glossary.test.ts`: all existing TCG glossary assertions pass importing `./tcg-glossary.js`. Fails before: test lives under apps/ingest.
5. **Glossary hygiene tests** in `packages/logic/src/glossary-hygiene.test.ts`: `normalizeGlossaryKey("Boss's Orders") === "bosss-orders"`, `normalizeGlossaryKey("Boss’d") === "bossd"`, `isRetiredGlossaryId("bosss-orders") === true`, `isRetiredGlossaryTerm("Boss's Orders") === true`, and `isRetiredGlossaryTerm("gusting") === false`. Fails before: `glossary-hygiene.ts` is not under logic.
6. **Workspace boundary rule valid imports** in `packages/config/eslint-rules/workspace-boundaries.test.js`: valid cases with no errors for:
   - `import { Source } from "@pokedojo/ingest-framework";` from `apps/ingest/src/sources/x.ts`
   - `import type { Decklist } from "@pokedojo/logic/meta-analysis";` from `scripts/lib/x.ts`
   - `import "@pokedojo/ui/globals.css";` from `apps/web/app/root.tsx`
   - `import { x } from "./sibling.js";` from `apps/ingest/src/x.ts`
   - `import { x } from "../lib/foo.js";` from `scripts/commands/x.ts`
7. **Workspace boundary rule package deep-src** in same test file: invalid with one `packageDeepSrc` error for static `@pokedojo/ingest-framework/src/source.js`, type-only `@pokedojo/ingest-framework/src/types.js`, re-export `export * from "@pokedojo/ingest-framework/src/source.js";`, and dynamic `import("@pokedojo/ingest-framework/src/source.js")`.
8. **Workspace boundary rule cross-workspace relative** in same test file: invalid with one `crossWorkspaceSrc` error for `import { x } from "../../apps/ingest/src/bigquery/raw-items.js";` from `scripts/lib/meta-bq.ts`, and for `import "../../../packages/ui/src/globals.css";` from `apps/web/app/root.tsx`; valid for relative same-workspace `../src/x.js` from `apps/web/app/root.tsx` if test filename is in web.
9. **Workspace boundary rule forbidden edges** in same test file: invalid with `forbiddenEdge` for `import { Source } from "@pokedojo/ingest-framework";` and `import { x } from "@pokedojo/ingest/youtube";` from `apps/web/app/root.tsx`, including dynamic `import("@pokedojo/ingest-framework")`; valid for the same sources from `apps/ingest/src/x.ts`.
10. **Workspace boundary rule remaining syntax nodes** in same test file:
    - invalid `ExportNamedDeclaration` with source: `export { Source } from "@pokedojo/ingest-framework/src/source.js";` from `apps/ingest/src/x.ts` yields `errors: [{ messageId: "packageDeepSrc" }]`.
    - invalid `TSImportType`: `type WorkUnitType = import("@pokedojo/ingest-framework/src/types.js").WorkUnit;` from `apps/ingest/src/x.ts` yields `errors: [{ messageId: "packageDeepSrc" }]`.
    - invalid template-literal dynamic import: `const load = () => import(\`@pokedojo/ingest-framework/src/source.js\`);` from `apps/ingest/src/x.ts` yields `errors: [{ messageId: "packageDeepSrc" }]`.
    - valid `TSImportType` root: `type WorkUnitType = import("@pokedojo/ingest-framework").WorkUnit;` from `apps/ingest/src/x.ts` yields no errors.
    - valid template-literal root dynamic import: `const load = () => import(\`@pokedojo/ingest-framework\`);` from `apps/ingest/src/x.ts` yields no errors.
11. **Logic seam lint config integration**: replay files under `scripts/`:
    - Create `scripts/__lint_replay_meta.ts` with `import type { Decklist } from "@pokedojo/logic/meta-analysis"; export type ReplayDecklist = Decklist;` and run `pnpm --filter @pokedojo/scripts exec eslint __lint_replay_meta.ts`; expect exit 0 and no output.
    - Create `scripts/__lint_replay_logic.ts` with `import type { Decklist } from "@pokedojo/logic/deck-audit/types.js"; export const load = () => import("@pokedojo/logic/deck-audit/types.js");` and run `pnpm --filter @pokedojo/scripts exec eslint __lint_replay_logic.ts`; expect exit 1 with the logic seam message `"Import from the @pokedojo/logic root or its declared ./meta-analysis subpath."` reported for both the static import and the dynamic import. Remove both replay files after the check.
12. **Lockfile and manifest checks**: `apps/web/package.json` has no `@pokedojo/ingest-framework`; `scripts/package.json` has `@pokedojo/ingest: workspace:*`; `packages/logic/package.json` has `.` and `./meta-analysis`; `packages/ui/package.json` has `.` and `./globals.css`; `apps/ingest/package.json` has exactly the five named transcript exports; `pnpm install --frozen-lockfile` exits 0; lockfile diff touches only those importer entries.
13. **Web CSS and build checks**: `apps/web/app/root.tsx` and `apps/web/.storybook/preview.tsx` each contain `import "@pokedojo/ui/globals.css";`; no import in `apps/web` references `@pokedojo/ui/src` or a relative path into `packages/ui/src`; `pnpm --filter web build` exits 0, `find apps/web/build -name '*.css' -type f -print -quit` prints a path, and `grep -Rqs -- "--brand: 48 100% 51%" apps/web/build` exits 0.
14. **Ingest deploy packaging check**: `pnpm --filter @pokedojo/ingest deploy --prod /tmp/p624-ingest-out` exits 0, `/tmp/p624-ingest-out/node_modules/@pokedojo/ingest-framework/src/index.ts` exists, and `(cd /tmp/p624-ingest-out && ./node_modules/.bin/tsx -e 'import("@pokedojo/ingest-framework").then((m) => console.log(typeof m.BatchLoaderLive, typeof m.SourceMutexLive, typeof m.latestRawItems))')` prints `function function function`.

## Verification commands

Run from the ticket worktree:

- `grep -rn "@pokedojo/ingest-framework/src/" apps packages scripts infra` -> no output, exit 1.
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
- `pnpm --filter web build`
- `test -n "$(find apps/web/build -name '*.css' -type f -print -quit)"` -> prints a CSS path.
- `grep -Rqs -- "--brand: 48 100% 51%" apps/web/build` -> exit 0.
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- Logic seam replay: create `scripts/__lint_replay_meta.ts` with `import type { Decklist } from "@pokedojo/logic/meta-analysis"; export type ReplayDecklist = Decklist;`; run `pnpm --filter @pokedojo/scripts exec eslint __lint_replay_meta.ts` -> exit 0, no output. Create `scripts/__lint_replay_logic.ts` with `import type { Decklist } from "@pokedojo/logic/deck-audit/types.js"; export const load = () => import("@pokedojo/logic/deck-audit/types.js");`; run `pnpm --filter @pokedojo/scripts exec eslint __lint_replay_logic.ts` -> exit 1 with two reports containing `"Import from the @pokedojo/logic root or its declared ./meta-analysis subpath."`; remove both replay files.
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
- Stop and return to planning if any cross-workspace import cycle appears, if a package export cannot be resolved by TypeScript/Vite/tsx, if the UI exports map breaks existing root imports, if lint config negation fails to allow only `@pokedojo/logic/meta-analysis`, or if deploy output fails to resolve the framework root.
- Do not add a wildcard export, lint ignore, or app shim for a helper that can live in a package.

## Open gaps

None. All behavior and scope decisions are settled in the approved plan.
