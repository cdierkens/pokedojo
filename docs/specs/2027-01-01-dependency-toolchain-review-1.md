---
title: Align dependency toolchain and make the ingest runtime reproducible
status: active
date: 2027-01-01
Supersedes: docs/specs/2027-01-01-dependency-toolchain.md
---

# Align dependency toolchain and make the ingest runtime reproducible

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/623
- Plan: `docs/plans/2027-01-01-dependency-toolchain.md` (status active; approved by Chris on 2027-01-01 with "Approved"; plan challenge round 1 pass/proceed confidence 90, 0 findings, 0 missing audits at `docs/reports/challenge-artifact-plan-2027-01-01-dependency-toolchain-round-1.report.json`)
- Review: `docs/reports/review-change-623-round-1.report.json` (partial/revise confidence 90; accepted low finding F1). This revision adds `packages/types/vitest.config.ts` so Vitest 4 excludes generated `dist` tests, includes it in the package lint/typecheck tsconfig with a separate build tsconfig preserving output, and updates the types verification to assert 14 files/120 tests with `dist` present. It stays within approved plan behavior and scope; no new human approval is required.
- Glossary and ADRs: None new. No glossary or ADR changes.

## Change summary

Align every workspace Vitest and Vite declaration to the shared catalog. Remove the four unused direct web dependencies and update the version baseline to match actual imports. Make the ingest image use the frozen-lockfile `tsx` runtime by moving `tsx` into `apps/ingest` production dependencies, removing the global npm install, checking the local binary during the Docker build, and invoking `./node_modules/.bin/tsx src/main.ts`.

No application source code changes. No new unit test files. Add one package Vitest config file for test discovery so generated `dist` tests are excluded, include it in the package lint/typecheck tsconfig, and move emit settings to `tsconfig.build.json` so the build output layout stays unchanged. Verification uses frozen installs, lockfile inspection, package-version checks, source import scans, existing test suites, the web production build, and a real Docker image build plus container health check.

## Code touchpoints

### 1. `packages/types/package.json`

- Change line 21 under `devDependencies` from `"vitest": "^2.1.8"` to `"vitest": "catalog:"`.
- Change the build and dev scripts so emitted build output stays under the same layout while the base tsconfig covers both source and Vitest config:
  - `"build": "tsc -p tsconfig.build.json"` (was `"tsc"`)
  - `"dev": "tsc -p tsconfig.build.json --watch"` (was `"tsc --watch"`)
- Keep `"typecheck": "tsc --noEmit"` using `tsconfig.json`, which now includes `vitest.config.ts`.
- Leave all other fields and dependencies unchanged.

### 2. `packages/types/vitest.config.ts` (new)

Create a package Vitest config following the `packages/db/vitest.config.ts` pattern so Vitest 4 excludes generated `dist` test copies:

```ts
import { configDefaults, defineConfig } from "vitest/config";

// Vitest 4 no longer excludes dist by default and this package compiles tests
// into dist, so exclude generated output from test discovery.
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "**/dist/**"],
  },
});
```

- No new dependency is required; `vitest` is already a devDependency and `vitest/config` is available from it.

### 3. `packages/types/tsconfig.json`

- Replace the emit-specific configuration with the lint/typecheck project that includes both source and the new Vitest config:

```json
{
  "extends": "../config/base.tsconfig.json",
  "include": ["src", "vitest.config.ts"]
}
```

- Remove `compilerOptions.outDir` and `compilerOptions.rootDir` from this file. Keeping `rootDir: "./src"` here would make TypeScript reject `vitest.config.ts` as outside the root directory (TS6059); changing rootDir to `.` would alter emitted output paths.
- The shared ESLint config uses `projectService: true`; including `vitest.config.ts` here lets `pnpm lint` lint the new config and `pnpm typecheck` typecheck it without a default-project exception.

### 4. `packages/types/tsconfig.build.json` (new)

- Add the build-only configuration that preserves the existing emitted output layout:

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src"]
}
```

- `tsc -p tsconfig.build.json` continues emitting `src` files to `dist/index.js`, `dist/**/*.js`, and the existing declaration files. It must not emit `dist/src/...` or compile `vitest.config.ts` into `dist`.

### 5. `packages/db/package.json`

- Change line 41 under `devDependencies` from `"vitest": "^4.1.7"` to `"vitest": "catalog:"`.
- Leave all other fields and dependencies unchanged.

### 6. `apps/web/package.json`

- Remove these four keys from `dependencies`:
  - `"react-markdown": "^10.1.0"`
  - `"remark-gfm": "^4.0.1"`
  - `"zod": "^4.4.3"`
  - `"zodix": "^0.4.4"`
- Remove the trailing comma on the new last entry after `"xstate"` so the JSON object remains valid: `"xstate": "^5.31.1"` becomes the final dependency with no comma.
- Leave all other dependencies and devDependencies unchanged.

### 7. `apps/ingest/package.json`

- Move `"tsx": "^4.22.3"` from `devDependencies` (currently line 59) to `dependencies`.
- In `dependencies`, place it in alphabetical order after `"puppeteer-extra-plugin-stealth": "^2.11.2"` and before `"youtube-transcript": "^1.3.1"`:
  ```json
      "puppeteer-extra-plugin-stealth": "^2.11.2",
      "tsx": "^4.22.3",
      "youtube-transcript": "^1.3.1"
  ```
- Remove `"tsx": "^4.22.3"` from `devDependencies` and keep `@types/node`, `typescript`, and `vitest` entries valid.
- Do not change scripts or other dependencies.

### 8. `apps/ingest/Dockerfile`

- Delete line 32: `RUN npm install -g tsx`.
- Keep builder lines `RUN pnpm install --frozen-lockfile` and `RUN pnpm --filter @pokedojo/ingest deploy --prod /app/out` unchanged.
- Keep the Chrome install block and `CHROME_VERSION` pin unchanged.
- After `COPY --from=builder /app/out ./`, add:
  ```dockerfile
  RUN ./node_modules/.bin/tsx --version
  ```
- Change the final command from `CMD ["tsx", "src/main.ts"]` to:
  ```dockerfile
  CMD ["./node_modules/.bin/tsx", "src/main.ts"]
  ```
- Keep `EXPOSE 8080` and `ENV PORT=8080` unchanged.

### 9. `pnpm-lock.yaml`

- Refresh with repository pnpm 9.15.9 after the manifest edits. Do not hand-edit unrelated sections.
- Expected importer changes:
  - `packages/types.devDependencies.vitest` becomes `specifier: 'catalog:'` and resolves to `4.1.7` instead of `specifier: ^2.1.8` / `version: 2.1.9(...)`.
  - `packages/db.devDependencies.vitest` becomes `specifier: 'catalog:'` and still resolves to `4.1.7`.
  - `apps/ingest.dependencies.tsx` appears with `specifier: ^4.22.3` and `version: 4.22.3`; the `apps/ingest.devDependencies.tsx` entry is gone.
  - `apps/web.dependencies` no longer contains `react-markdown`, `remark-gfm`, `zod`, or `zodix`.
- Expected removal of now-unreferenced snapshots/resolutions: `vitest@2.1.9` and `vite@5.4.21` must no longer appear. `zod@4.4.3` may disappear; `zod@3.25.76` remains if still required transitively by root dev tooling such as `@effect-patterns/ep-cli`.
- No unrelated dependency versions, catalog entries, or package resolutions may change. The lockfile diff is limited to the importer edits and prune of package snapshots no longer reachable from them. Adding the Vitest config and TypeScript config files does not require a lockfile change beyond this.

### 10. `docs/agents/version-baseline.md`

- In `## Build & Tooling`, replace the `tsx` row (currently line 34):
  ```markdown
  | `tsx` | **4.22.3** | Pinned | Ingest production runtime from the frozen lockfile via `pnpm --filter @pokedojo/ingest deploy --prod`; image runs `./node_modules/.bin/tsx` |
  ```
- In `## Data & Validation`, remove the `zod` and `zodix` rows (currently lines 54-55) and update the `@effect/schema` row note to:
  ```markdown
  | `@effect/schema` | *(bundled with effect 3.21.2)* | Stable | Primary validation library; no direct Zod or zodix dependency (Zod may appear transitively in root dev tooling). |
  ```
- In `## Content & Markdown`, remove the `react-markdown` and `remark-gfm` rows (currently lines 67-68). Keep `markdown-to-jsx`, `gray-matter`, `cheerio`, and `isbot`.
- In `## Version Mismatches & Tensions`:
  - Remove the `### 2. Zod vs @effect/schema` section.
  - Remove the `### 6. Vitest version split` section.
  - Renumber the remaining section headings in order: `### 1. React Router v8 (no @remix-run/*)`, `### 2. Tailwind v3 (not v4)`, `### 3. Effect v3 (not v4)`, `### 4. ESLint 10`.
- Leave frontmatter, `Generated`, `Source`, and `## Catalog Management` unchanged. Do not edit historical audit, plan, spec, or report files.

## Data and interface shapes

No application data shapes, Effect schemas, HTTP APIs, or storage formats change.

Manifest and runtime shapes:

- `packages/types/package.json` and `packages/db/package.json`: `devDependencies.vitest` is the string `"catalog:"`.
- `apps/web/package.json`: `dependencies` is an object that retains existing keys except `react-markdown`, `remark-gfm`, `zod`, and `zodix`.
- `apps/ingest/package.json`: `dependencies.tsx` is `"^4.22.3"`; `devDependencies` has no `tsx` key.
- `pnpm-lock.yaml` importers: `packages/types` and `packages/db` record the catalog specifier for `vitest`; `apps/ingest` records `tsx` under dependencies; `apps/web` omits the four removed dependency keys. The lockfile is generated and its exact peer suffix layout follows pnpm 9.15.9 output.
- Docker runtime contract: image filesystem includes `/app/node_modules/.bin/tsx` copied from the builder deploy output; the image has no globally installed `tsx`; build runs `./node_modules/.bin/tsx --version`; runtime command is `./node_modules/.bin/tsx src/main.ts` with working directory `/app`. Existing `GET /health` contract on port `8080` is unchanged and returns `ok`.

- `packages/types` test discovery: the package `vitest.config.ts` merges `configDefaults.exclude` with `**/dist/**`, so source tests under `src/**/*.test.ts` remain the only discovered test files even when compiled `dist` output exists.
- `packages/types` TypeScript shape: `tsconfig.json` covers `src` and `vitest.config.ts` for lint/typecheck only; `tsconfig.build.json` keeps `rootDir: ./src` and `outDir: ./dist` for `build` and `dev`, so emitted file paths remain `dist/index.js`, `dist/**/*.js`, and declarations, with no `dist/src/...` and no emitted config file.

Backward compatibility:

- No public API, Firestore schema, CLI command, or HTTP route changes.
- Local development scripts continue using existing workspace `tsx` invocations. Only the container runtime path changes from a global binary to the deployed local binary.
- The lockfile remains `lockfileVersion: '9.0'` with existing catalog entries unchanged.

## Test cases

These checks verify the approved plan's acceptance criteria. Existing application tests are regression checks; command checks and manifest assertions cover the one-time dependency and runtime changes. Exact commands are in `## Verification commands`.

1. **Catalog Vitest manifest assertion (fails before implementation).** Parse `packages/types/package.json` and `packages/db/package.json` and assert `devDependencies.vitest === "catalog:"` in both. Before the change this fails because the values are `^2.1.8` and `^4.1.7`.
2. **Unused web dependency removal (fails before implementation).** Parse `apps/web/package.json` and assert none of `react-markdown`, `remark-gfm`, `zod`, or `zodix` exists in `dependencies`. Before the change this fails because all four keys exist. Additionally run the source scan over apps, packages, scripts, and infra with package manifests and the lockfile excluded, and assert zero source references; before the change that scan already returns no source hits while the manifest assertion fails, and after removal both the manifest assertion and source scan pass.
3. **Frozen lockfile consistency (fails before lockfile refresh).** After editing manifests without refreshing the lockfile, `pnpm install --frozen-lockfile` must fail because the lockfile no longer matches the manifests. After refreshing with pnpm 9.15.9 it must exit 0. Assert `pnpm-lock.yaml` contains no `vitest@2.1.9`, no `vite@5.4.21`, and no `specifier: ^2.1.8`; before implementation those entries exist, so the assertion fails.
4. **Types tests on the catalog runner with dist excluded and build layout preserved (fails before fix).** Assert `pnpm --filter @pokedojo/types exec vitest --version` reports `vitest/4.1.7`; before the migration it reports `vitest/2.1.9`, so the version check fails. Run `pnpm --filter @pokedojo/types build` and assert `packages/types/dist/index.js` exists and `packages/types/dist/src/index.js` does not exist. Then run `pnpm --filter @pokedojo/types exec vitest list --filesOnly` and `pnpm --filter @pokedojo/types test`; assert exactly 14 `src/...` test files and 120 tests pass with no `dist/` test files discovered. Before adding the Vitest config, with `dist` present, the list and test run include 14 `dist/*.test.js` files and report 28 files and 240 tests, so the assertion fails. Run `pnpm --filter @pokedojo/types typecheck` and `pnpm --filter @pokedojo/types lint`; both must exit 0 with the new config included by `tsconfig.json` and no default-project lint exception.
5. **Web removal regression check (expected pass before and after).** Run `pnpm --filter web test` and `pnpm turbo build --filter=web`; both must exit 0. Before removal they also pass. A failure after removal proves a hidden import or build dependency on one of the removed packages and blocks the change.
6. **Ingest deploy output contains the lockfile `tsx` (fails before implementation).** Assert `apps/ingest/package.json` has `dependencies.tsx === "^4.22.3"` and no `devDependencies.tsx`; before the change this fails because `tsx` is only a devDependency. Run `pnpm --filter @pokedojo/ingest deploy --prod /tmp/p623-ingest-out`, assert `/tmp/p623-ingest-out/node_modules/.bin/tsx` is executable, and assert `--version` prints `tsx v4.22.3`. Before the change the deploy succeeds but the local binary is absent, so the assertion fails.
7. **Dockerfile static runtime assertions (fail before implementation).** Assert `apps/ingest/Dockerfile` contains no `npm install -g tsx`, contains `RUN ./node_modules/.bin/tsx --version`, and contains `CMD ["./node_modules/.bin/tsx", "src/main.ts"]`. Before the change the file has the unpinned global install, no build-time version check, and `CMD ["tsx", "src/main.ts"]`, so all three assertions fail.
8. **Docker image local runtime and no global fallback (fails before implementation).** Build `pokedojo-ingest:623` and assert `docker run --rm pokedojo-ingest:623 ./node_modules/.bin/tsx --version` prints `tsx v4.22.3`. Assert `docker run --rm --entrypoint sh pokedojo-ingest:623 -c 'command -v tsx'` fails with no path output. Before the change the local binary is missing and the global install resolves to `/usr/local/bin/tsx`, so both assertions fail.
9. **Docker container health and startup (regression check, fails if the new runtime path is wrong).** Start the image on port `18080`, poll `GET /health`, and assert a `200` response with body `ok`. Inspect logs for the ingest startup line containing `Ingest server starting on :8080` and `local mode`, then stop the container. Before the change the server starts via global `tsx`; after the change the same check proves the local binary runs the server entrypoint. Failure of the new command path fails this check.
10. **Version baseline docs (fails before implementation).** Assert `docs/agents/version-baseline.md` has no table row for `zod`, `zodix`, `react-markdown`, or `remark-gfm`; has no `### 2. Zod vs @effect/schema` or `### 6. Vitest version split` heading; contains `no direct Zod or zodix dependency`; contains `Ingest production runtime from the frozen lockfile`; and still contains the `markdown-to-jsx` row, the `@effect/schema` row, and the Chrome pin note containing `CHROME_VERSION` in `apps/ingest/Dockerfile`. Before the change the removed rows and stale headings exist, so the assertions fail; the retained-entry assertions also fail if those entries are deleted or corrupted during editing.
11. **Workspace green check (regression check).** Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `git diff --check`; all must exit 0. These pass on the baseline and after the change. Any failure blocks merge.

## Verification commands

Run from the ticket worktree root on branch `fix/623-dependency-toolchain` with pnpm 9.15.9 and Docker 29.7.2 available.

Slice 1 manifest and lockfile checks:

```bash
node -e 'const fs=require("node:fs"); for (const p of ["packages/types/package.json","packages/db/package.json"]) { const j=JSON.parse(fs.readFileSync(p,"utf8")); if (j.devDependencies.vitest !== "catalog:") throw new Error(p); }'
node -e 'const fs=require("node:fs"); const j=JSON.parse(fs.readFileSync("apps/web/package.json","utf8")); for (const n of ["react-markdown","remark-gfm","zod","zodix"]) if (n in j.dependencies) throw new Error(n);'
rg -n --hidden --glob '!node_modules' --glob '!.git' --glob '!pnpm-lock.yaml' --glob '!**/package.json' --glob '!docs/**' '(react-markdown|remark-gfm|zodix|["'"'"']zod["'"'"'])' apps packages scripts infra
test -f packages/types/vitest.config.ts
```

Expected: the manifest Node check exits 0; the source scan excluding package manifests returns no matches (exit 1) before and after the manifest removal; the Vitest config file exists. Before removal the manifest Node check is expected to fail with one of the four removed keys.

```bash
pnpm install
pnpm install --frozen-lockfile
pnpm --filter @pokedojo/types exec vitest --version
pnpm --filter web exec vitest --version
pnpm --filter @pokedojo/db exec vitest --version
```

Expected: `pnpm install` updates only the expected lockfile importers and pruned snapshots; the frozen install exits 0; all three Vitest commands report `vitest/4.1.7`.

```bash
grep -nE 'vitest@2\.1\.9|vite@5\.4\.21|specifier: \^2\.1\.8' pnpm-lock.yaml
```

Expected: no output (exit 1). Also inspect `git diff -- pnpm-lock.yaml` and confirm no unrelated versions changed.

```bash
pnpm --filter @pokedojo/types build
test -f packages/types/dist/index.js
test ! -f packages/types/dist/src/index.js
pnpm --filter @pokedojo/types exec vitest list --filesOnly
pnpm --filter @pokedojo/types test
pnpm --filter @pokedojo/types typecheck
pnpm --filter @pokedojo/types lint
pnpm --filter web test
pnpm turbo build --filter=web
```

Expected: the types build creates `packages/types/dist/index.js` and does not create `packages/types/dist/src/index.js` (existing build layout preserved); `vitest list --filesOnly` lists only 14 `src/...` test files and no `dist/...`; types tests pass exactly 14 files and 120 tests with `dist` present; types typecheck and lint exit 0 with `vitest.config.ts` covered; web tests exit 0; web production build exits 0.

Slice 2 deploy and Docker checks:

```bash
node -e 'const fs=require("node:fs"); const j=JSON.parse(fs.readFileSync("apps/ingest/package.json","utf8")); if (j.dependencies.tsx !== "^4.22.3" || j.devDependencies.tsx !== undefined) throw new Error("tsx placement");'
! grep -n 'npm install -g tsx' apps/ingest/Dockerfile
grep -n 'RUN ./node_modules/.bin/tsx --version' apps/ingest/Dockerfile
grep -n 'CMD \["\./node_modules/\.bin/tsx", "src/main.ts"\]' apps/ingest/Dockerfile
```

Expected: all assertions pass; the Dockerfile contains the local version check and local CMD and no global install.

```bash
rm -rf /tmp/p623-ingest-out
pnpm --filter @pokedojo/ingest deploy --prod /tmp/p623-ingest-out
test -x /tmp/p623-ingest-out/node_modules/.bin/tsx
/tmp/p623-ingest-out/node_modules/.bin/tsx --version
pnpm --filter @pokedojo/ingest test
```

Expected: deploy exits 0; `node_modules/.bin/tsx` is executable; version prints `tsx v4.22.3`; ingest tests pass 124 files and 1226 tests.

```bash
docker build -f apps/ingest/Dockerfile -t pokedojo-ingest:623 .
docker run --rm pokedojo-ingest:623 ./node_modules/.bin/tsx --version
docker run --rm --entrypoint sh pokedojo-ingest:623 -c 'command -v tsx'
```

Expected: build exits 0 and its log shows `tsx v4.22.3` from the build-time check; the first run prints `tsx v4.22.3`; the second run exits non-zero with no path (no global `tsx`).

```bash
docker run -d --rm --name p623-ingest -p 18080:8080 pokedojo-ingest:623
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  body="$(curl -fsS http://127.0.0.1:18080/health 2>/dev/null || true)"
  if [ "$body" = "ok" ]; then break; fi
  sleep 1
done
test "$(curl -fsS http://127.0.0.1:18080/health)" = "ok"
docker logs p623-ingest
docker stop p623-ingest
```

Expected: `/health` returns `ok` with HTTP 200; logs contain the ingest startup line on port `8080` in `local mode`; the container stops cleanly.

Manual QA recording step: after the health check, update ticket #623 `## Manual QA` checkbox `Confirm the ingest image starts with the pinned or built runtime and reports the expected tsx version where applicable` with the built image tag or digest, the `tsx v4.22.3` output from the image, the `/health` `ok` response, and the container startup log line.

Docs and full verification:

```bash
! grep -nE '^\| `(zod|zodix|react-markdown|remark-gfm)` \|' docs/agents/version-baseline.md
! grep -nE '^### (2\. Zod vs @effect/schema|6\. Vitest version split)$' docs/agents/version-baseline.md
grep -n 'no direct Zod or zodix dependency' docs/agents/version-baseline.md
grep -n 'Ingest production runtime from the frozen lockfile' docs/agents/version-baseline.md
grep -nF '| `markdown-to-jsx` |' docs/agents/version-baseline.md
grep -nF '| `@effect/schema` |' docs/agents/version-baseline.md
grep -nF '`CHROME_VERSION` in `apps/ingest/Dockerfile`' docs/agents/version-baseline.md
pnpm lint
pnpm typecheck
pnpm test
git diff --check
```

Expected: all commands exit 0 with the expected doc lines present and removed stale lines absent; the three retained-entry grep commands print the `markdown-to-jsx` row, the `@effect/schema` row, and the Chrome pin note.

## Docs and generated updates

- Update `docs/agents/version-baseline.md` exactly as described in touchpoint 10.
- Regenerate `pnpm-lock.yaml` with pnpm 9.15.9; this is the only generated file. The review-1 fix adds the hand-written `packages/types/vitest.config.ts` and `packages/types/tsconfig.build.json`, updates `packages/types/tsconfig.json` and package scripts, and does not require a lockfile change.
- Do not update historical audit, plan, spec, release report, or PR files.
- No changes to `AGENTS.md`, `CONTEXT.md`, glossary, ADRs, or release docs.

## Rollback and stop points

Rollback:

- Slice 1 is independently revertable by restoring `packages/types/package.json` (including previous build/dev scripts and vitest version), removing `packages/types/vitest.config.ts` and `packages/types/tsconfig.build.json`, restoring `packages/types/tsconfig.json`, restoring `packages/db/package.json`, `apps/web/package.json`, `pnpm-lock.yaml`, and `docs/agents/version-baseline.md` to the pre-slice commit.
- Slice 2 is independently revertable by restoring `apps/ingest/package.json`, `apps/ingest/Dockerfile`, the ingest importer in `pnpm-lock.yaml`, and the `tsx` version-baseline row. Do not reintroduce an unpinned global `npm install -g tsx` as a silent fallback.
- No data migration or remote state rollback is required. If merge triggers a dev ingest deployment, rollback is a normal revert plus Cloud Run revision inspection, not manual production action.

Stop points that require returning to planning:

- `pnpm install` changes unrelated dependency resolutions or lockfile format fields.
- A removed web package turns out to have a real static or dynamic import or the web build/tests fail because of its removal.
- `packages/types` exposes a Vitest 4 behavior failure that requires a code, config, or dependency decision beyond the approved plan.
- `pnpm deploy --prod` does not emit the local `tsx` binary or transitive runtime, or the container `/health` or local binary checks fail in a way that requires a different runtime approach.
- If the Docker build is blocked by network or infrastructure rather than code, record the limitation in ticket and validation evidence, still verify the deploy output and local `tsx` binary, and do not weaken the Dockerfile pin to work around it; return to planning only if the code-level binary or health checks fail.
- Any requested change affects production deployment, CI workflow scope, package boundaries, or API behavior.

## Open gaps

None.
