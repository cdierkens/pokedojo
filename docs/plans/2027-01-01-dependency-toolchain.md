---
title: Align dependency toolchain and make the ingest runtime reproducible
status: active
date: 2027-01-01
---

# Align dependency toolchain and make the ingest runtime reproducible

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/623
- Worktree branch: `fix/623-dependency-toolchain`
- Worktree path: `.worktrees/fix-623-dependency-toolchain`
- Problem: `packages/types` pins Vitest 2.1.9 with Vite 5.4.21 while the workspace catalog pins Vitest 4.1.7 and Vite 7, so the same repo runs two test toolchains. `apps/web` declares `zod`, `zodix`, `react-markdown`, and `remark-gfm` with no source imports while `docs/agents/version-baseline.md` still describes them as active or migrating. `apps/ingest/Dockerfile` runs an unpinned global `npm install -g tsx` and uses that global binary as the production command.
- Intended outcome: All workspaces use the catalog Vitest/Vite toolchain. Unused web dependencies are removed after confirming there are no static or dynamic imports, and the version baseline matches actual imports. The ingest image runs a lockfile-pinned `tsx` runtime with no unpinned global install.
- Done criteria: `packages/types` uses catalog Vitest and Vite 7 resolves by the shared toolchain; removed web packages have no static or dynamic imports and no manifest entry; `pnpm-lock.yaml` is refreshed without unrelated upgrades; `docs/agents/version-baseline.md` matches actual dependencies; the ingest image uses the lockfile-backed `tsx` runtime and reports `tsx v4.22.3`; `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass; the Docker image builds, starts, and answers `/health`.

## Scope and non-goals

In scope:

- Change `packages/types/package.json:21` from `vitest: ^2.1.8` to `vitest: catalog:`.
- Change `packages/db/package.json:41` from `vitest: ^4.1.7` to `vitest: catalog:` so every workspace package follows the catalog version instead of a separate range. This resolves to the same 4.1.7 version and is not an upgrade.
- Remove `react-markdown`, `remark-gfm`, `zod`, and `zodix` from `apps/web/package.json:55-60`.
- Move `tsx` in `apps/ingest/package.json` from `devDependencies` to `dependencies`, remove the unpinned global `npm install -g tsx` from `apps/ingest/Dockerfile:32`, and run the local deployed binary in `CMD`.
- Refresh `pnpm-lock.yaml` with the repository-pinned pnpm 9.15.9, keeping only expected importer and resolution changes.
- Update `docs/agents/version-baseline.md` so the dependency tables and version-tension notes match the actual imports and the lockfile-backed ingest runtime.

Non-goals:

- No unrelated dependency upgrades or catalog version changes.
- No removal of transitive `zod` dependencies pulled by root development tooling such as `@effect-patterns/ep-cli`. This ticket removes only direct app dependencies and stale claims that `apps/web` uses them.
- No package-boundary or shared-helper work from audit findings F2 and F3 (tickets #624 and #625), including the existing `@pokedojo/ingest-framework` dependency in `apps/web`.
- No new CI job that builds the ingest Docker image on every pull request. The existing PR CI keeps its web build and smoke scope.
- No production image release, tag, flag, data migration, or runtime behavior change for ingest requests.
- No new glossary term or ADR. This is a reversible manifest, lockfile, Dockerfile, and documentation alignment.

## Behavior and systems model

Actors and triggers:

- A developer or CI runs `pnpm install --frozen-lockfile`. The manifests and `pnpm-lock.yaml` must agree, and every workspace package resolves the catalog Vitest 4.1.7 and Vite 7 toolchain.
- `packages/types` tests run under Vitest 4.1.7 instead of the isolated Vitest 2.1.9 toolchain. The package has no Vitest config, only Effect Schema unit tests, so the main expected difference is runner version behavior rather than configuration.
- `apps/web` builds and tests read the dependency list. Markdown rendering continues through `markdown-to-jsx`, and validation continues through Effect Schema. Removing the four direct dependencies must leave source imports, dynamic imports, tests, and the production build unchanged.
- The ingest image build runs `pnpm install --frozen-lockfile` and `pnpm --filter @pokedojo/ingest deploy --prod /app/out` in the builder. With `tsx` declared in production dependencies, the deploy output carries `tsx` and its locked dependencies, including `node_modules/.bin/tsx`. The runner copies `/app/out`, verifies the local binary by running `./node_modules/.bin/tsx --version`, and starts `src/main.ts` through `./node_modules/.bin/tsx`.
- The running ingest container keeps the same HTTP server behavior on port 8080 and `/health` returns `ok` without requiring Firestore credentials.

Failure and recovery paths:

- A manifest change without a matching lockfile makes `pnpm install --frozen-lockfile` fail in CI and Docker. Refresh and commit the lockfile in the same slice.
- A hidden static or dynamic import of a removed web package breaks the web build or tests. The source scan and production build/test suite catch it; restore that package only if a real import exists and record why.
- A Vitest 4 behavior difference in `packages/types` fails that package's tests. Fix only failures caused by the toolchain alignment; stop if failures are unrelated pre-existing issues.
- If `pnpm deploy --prod` does not include the local `tsx` binary or its transitive runtime dependencies, the image build check fails before shipping. Do not silently return to an unpinned global install; revise the runtime approach with evidence.
- Lockfile refresh could pull newer versions through ranges. Use the repository-pinned pnpm 9.15.9, inspect the lockfile diff, and stop if unrelated resolutions change.
- Merging the change touches `apps/ingest/**`, so the normal main workflow may deploy the ingest service to dev depending on path filters. The release stage owns that deploy and its readback; no production deployment happens without a separate tag and approval.

## Approach and tradeoffs

Chosen approach: align manifests to the catalog, remove confirmed unused direct dependencies, and make the ingest runtime come from the frozen lockfile through the production deploy output.

Why it fits:

- `packages/types` and `packages/db` become literal catalog consumers, so a future catalog change moves every workspace together. `packages/types` loses the separate Vitest 2 and Vite 5 copies from the lockfile.
- The web dependency cleanup is small and reversible. Source scans over apps, packages, scripts, and infra found no static or dynamic imports of the four packages; markdown rendering already uses `markdown-to-jsx` at `apps/web/app/routes/academy.$guide.$chapter.tsx:4` and `apps/web/app/routes/articles.$slug.tsx:9`.
- Moving `tsx` to `apps/ingest` production dependencies makes the runtime part of `pnpm deploy --prod` under `--frozen-lockfile`. The image stops downloading an unpinned global npm package at build time, and the lockfile pins `tsx` and its dependencies. The server command remains `tsx src/main.ts`, only invoked through the local deployed binary.
- A Dockerfile build step runs `./node_modules/.bin/tsx --version` after copying `/app/out`, so a missing or broken runtime fails the image build and the build log reports the version.

Tradeoffs and risks:

- The ingest deploy artifact now intentionally contains `tsx` and `esbuild` as production dependencies because `tsx` executes the production entrypoint. This is the dependency graph the image already relied on through a global install, now made explicit and lockfile-backed.
- Removing the four web packages changes the lockfile and installed `node_modules`, even though source imports do not change. The production build and test suite verify no hidden dependency remains.
- The exact global pin alternative (`npm install -g tsx@4.22.3`) is smaller in the Dockerfile but does not lock transitive dependencies and still downloads from npm during image build. The lockfile-backed local binary is more reproducible for the same runtime behavior.
- Compiling `apps/ingest` to `dist` and running `node dist/index.js` would change module resolution because workspace packages export TypeScript source (`packages/db/package.json` main is `./src/index.ts`, and ingest imports `@pokedojo/ingest-framework/src/*.js`). That is a larger packaging change and outside this ticket.
- No new unit test file is planned for manifest text. The verification uses frozen installs, lockfile inspection, Vitest version checks, the source import scan, web tests and build, the existing workspace test suite, and a real Docker build and container health check.

## Decisions

- **Use catalog Vitest for both `packages/types` and `packages/db`** (recorded by the agent; routine and reversible): this makes the workspace toolchain singular and prevents future catalog bumps from skipping `packages/db`. It does not upgrade `packages/db` because its range already resolves to 4.1.7.
- **Remove the four unused web packages and do not replace them** (recorded by the agent; routine and reversible): `markdown-to-jsx` and Effect Schema already cover the actual behavior, and the source scan finds no references. No code changes are needed in web routes.
- **Make `tsx` a production dependency of `apps/ingest` and run the local deployed binary** (recorded by the agent; routine and reversible): this uses the frozen lockfile and removes the unpinned global install while keeping the same runtime command. If the deploy output cannot provide the binary, stop and revise rather than falling back silently.
- **Refresh the lockfile with pnpm 9.15.9 and keep unrelated versions unchanged** (recorded by the agent; required by constraints): matches `packageManager` and keeps the diff reviewable.
- **Update `version-baseline.md` to actual direct dependencies** (recorded by the agent; required by done criteria): remove stale Zod/Zodix and React Markdown/Remark GFM rows and the stale tension sections, and note that Zod may remain only as transitive development tooling.
- **No glossary or ADR changes** (recorded by the agent): no new domain term or architectural tradeoff is introduced.

## Rejected alternatives

- **Pin global `tsx` to `4.22.3` only.** This matches the ticket wording and is small, but it leaves transitive packages to npm resolution at build time and keeps a network download in the runner stage. The lockfile-backed local dependency is stronger for the same runtime behavior.
- **Compile ingest to `dist` and run `node dist/index.js`.** The ingest app consumes workspace packages that export TypeScript source and deep `src/*.js` specifiers. A compiled runtime would fail or require a much larger packaging refactor, violating the unchanged-runtime constraint.
- **Add `tsx` to the root package dependencies.** `pnpm --filter @pokedojo/ingest deploy --prod` selects the ingest package's production graph, not arbitrary root dev tools. The dependency belongs on the ingest package that executes it.
- **Keep `packages/db` on `^4.1.7`.** It currently resolves to the catalog version, but the specifier would drift independently on future catalog updates and would not satisfy one catalog-managed toolchain.
- **Leave legacy rows in `version-baseline.md` with "unused" notes.** The ticket explicitly requires the baseline to match actual imports; stale rows caused the confusion in the first place.
- **Add an ingest Docker build to PR CI.** Useful later, but it expands CI scope and runtime beyond this dependency ticket, which can verify the image locally and through the normal deployment path.

## Repo facts

- `pnpm-workspace.yaml:7-20` defines the default catalog: `vite: ^7.0.0`, `vitest: 4.1.7`, and `@vitest/coverage-v8: 4.1.7`.
- `packages/types/package.json:21` declares `vitest: ^2.1.8`. The lockfile has separate `vitest@2.1.9` and `vitest@4.1.7` resolutions and `vite@5.4.21` and `vite@7.3.6` resolutions. `pnpm --filter @pokedojo/types exec vitest --version` reports `vitest/2.1.9`; `web` and `packages/db` report `vitest/4.1.7`.
- `packages/db/package.json:41` declares `vitest: ^4.1.7` instead of `catalog:`. All other workspace Vitest and Vite declarations already use `catalog:`.
- `apps/web/package.json:55,57,59,60` declares `react-markdown`, `remark-gfm`, `zod`, and `zodix`. A repository source scan for static imports, `require`, and dynamic `import()` references found only those manifest lines and the stale version-baseline text, with no source usage. `markdown-to-jsx` is imported by `apps/web/app/routes/academy.$guide.$chapter.tsx:4` and `apps/web/app/routes/articles.$slug.tsx:9`.
- `zod` also appears transitively under root development tooling such as `@effect-patterns/ep-cli` in `pnpm-lock.yaml`; that is not an app dependency and stays outside the cleanup.
- `apps/ingest/Dockerfile:9-10` runs `pnpm install --frozen-lockfile` and `pnpm --filter @pokedojo/ingest deploy --prod /app/out`. Line 32 runs `npm install -g tsx`, line 33 copies `/app/out`, and line 38 runs `CMD ["tsx", "src/main.ts"]`.
- `apps/ingest/package.json:59` currently puts `tsx: ^4.22.3` in `devDependencies`; the lockfile resolves `tsx@4.22.3`. A planning deploy of the current tree to `/tmp/p623-ingest-out` confirms the production output has no `tsx` and only `patchright-core` in `node_modules/.bin`, so the current image relies on the global install.
- `apps/ingest/src/server.ts` exposes `GET /health` returning `ok`, and `apps/ingest/src/main.ts` starts the `/health` server on `PORT ?? "8080"`. `getDb()` in `packages/db/src/firestore.ts` initializes a Firestore client object on first call and does not require credentials for the health route.
- `docs/agents/version-baseline.md:34,54-55,67-68,115-118,132-135` still describes `tsx` as a generic app dependency, lists Zod/Zodix and React Markdown/Remark GFM as present or migrating in `apps/web`, and documents the Vitest 2/4 split.
- Local baseline at `origin/main` `c6b0cde` in this worktree: `pnpm --filter @pokedojo/types test` passes 14 files and 120 tests under Vitest 2.1.9; `pnpm --filter @pokedojo/ingest test` passes 124 files and 1226 tests; root `pnpm exec tsx --version` is `tsx v4.22.3`. Main CI run `53103880516` on `c6b0cde` passed all checks. Docker CLI server version 29.7.2 is available for image verification.
- `git status` in the ticket worktree is clean at `c6b0cde` after fast-forwarding to `origin/main`.

## Planning lenses

- **Lenses:** None. The change touches package manifests, the lockfile, the ingest Docker runtime, and version documentation; it adds no UI, public API contract, or data model behavior.

## Slices

### Slice 1: Align the workspace test toolchain and remove unused web dependencies

- **Value:** Every workspace runs the catalog Vitest 4.1.7 and Vite 7 toolchain, the web package drops four unused direct dependencies, and the version baseline stops claiming they are present.
- **Scope:** `packages/types/package.json`, `packages/db/package.json`, `apps/web/package.json`, `pnpm-lock.yaml`, and `docs/agents/version-baseline.md` sections for Vitest, Zod/Zodix, React Markdown/Remark GFM, and the removed version-tension notes.
- **Behavior and failure paths:** A frozen install requires the refreshed lockfile. `packages/types` tests execute under Vitest 4.1.7. Web source and build continue to use `markdown-to-jsx` and Effect Schema with no removed-package imports. Any hidden import or Vitest 4 behavior failure stops the slice for investigation instead of restoring stale dependencies blindly.
- **Acceptance criteria:** `packages/types/package.json` and `packages/db/package.json` use `vitest: catalog:`; `apps/web/package.json` has no `react-markdown`, `remark-gfm`, `zod`, or `zodix` entries; the source scan finds zero static or dynamic imports of the four removed packages; the lockfile resolves `vitest@4.1.7` and `vite@7.3.6` for the workspace with no `vitest@2.1.9` or `vite@5.4.21` resolutions; `version-baseline.md` no longer lists those packages as active or migrating and no longer documents a Vitest split; `pnpm lint`, `pnpm typecheck`, `pnpm test`, and the web production build pass.
- **Verification:**
  - Run `pnpm install` with pnpm 9.15.9 and inspect `git diff -- pnpm-lock.yaml` for only expected importer and removed-resolution changes.
  - Run `pnpm install --frozen-lockfile` to confirm the lockfile is consistent.
  - Check `pnpm --filter @pokedojo/types exec vitest --version` reports `vitest/4.1.7`; spot-check `pnpm --filter web exec vitest --version` and `pnpm --filter @pokedojo/db exec vitest --version`.
  - Run the source scan for `react-markdown`, `remark-gfm`, `zod`, and `zodix` across apps, packages, scripts, and infra and confirm no source/import hits remain.
  - Run `pnpm --filter @pokedojo/types test`, `pnpm --filter web test`, and `pnpm turbo build --filter=web` or the production build path used by the repo.
  - Run `pnpm lint && pnpm typecheck && pnpm test`.
- **Docs updates:** `docs/agents/version-baseline.md`; remove the Zod/Zodix rows and stale tension section, remove the React Markdown/Remark GFM rows, remove or rewrite the Vitest split section, and keep the `@effect/schema` and `markdown-to-jsx` facts accurate.
- **Depends on:** none.
- **Rollback or stop:** Revert the slice commit to restore manifests, lockfile, and docs. Stop and escalate if the lockfile changes unrelated versions, if a removed package has a real dynamic import, or if Vitest 4 exposes unrelated failures in `packages/types`.

### Slice 2: Run the ingest image with the lockfile-pinned `tsx` runtime

- **Value:** The ingest image has no unpinned global npm install, uses the frozen-lockfile runtime, and still starts the same server command.
- **Scope:** `apps/ingest/package.json`, `apps/ingest/Dockerfile`, `pnpm-lock.yaml` importer update, and the `tsx` row in `docs/agents/version-baseline.md`.
- **Behavior and failure paths:** Moving `tsx` to `dependencies` makes `pnpm --filter @pokedojo/ingest deploy --prod` include `tsx` and its locked dependencies. The builder copies `/app/out`; the runner verifies `./node_modules/.bin/tsx --version` at build time and uses `CMD ["./node_modules/.bin/tsx", "src/main.ts"]`. A missing binary, broken deploy output, or incompatible runtime fails the Docker build or container start. The HTTP server still listens on port 8080 and `/health` returns `ok`.
- **Acceptance criteria:** `apps/ingest/package.json` lists `tsx` in `dependencies` and not in `devDependencies`; `apps/ingest/Dockerfile` contains no unpinned `npm install -g tsx`, copies `/app/out`, verifies the local `tsx` binary at build time, and starts `src/main.ts` through `./node_modules/.bin/tsx`; `pnpm --filter @pokedojo/ingest deploy --prod` output contains `node_modules/.bin/tsx` and reports `tsx v4.22.3`; the image builds, starts, and returns `ok` from `/health`; the existing ingest test suite and full workspace checks pass; `version-baseline.md` records `tsx` as the lockfile-pinned ingest runtime.
- **Verification:**
  - Run `pnpm install` with pnpm 9.15.9 and confirm the only ingest importer/lockfile change is the `tsx` dependency classification.
  - Run `pnpm --filter @pokedojo/ingest deploy --prod /tmp/p623-ingest-out` and verify `/tmp/p623-ingest-out/node_modules/.bin/tsx --version` prints `tsx v4.22.3` with `node_modules/tsx` present.
  - Run `docker build -f apps/ingest/Dockerfile -t pokedojo-ingest:623 .`; the build-time `tsx --version` step must succeed.
  - Run `docker run --rm pokedojo-ingest:623 ./node_modules/.bin/tsx --version` and confirm `tsx v4.22.3`.
  - Start the container on a local port, poll `GET /health` until it returns `ok`, inspect container logs for the ingest startup line, and stop/remove the container. Record the version and health evidence in the ticket Manual QA.
  - Run `pnpm --filter @pokedojo/ingest test`, `pnpm lint && pnpm typecheck && pnpm test`, and `git diff --check`.
- **Docs updates:** Update the `tsx` row in `docs/agents/version-baseline.md` to state the ingest image runs the lockfile-pinned binary through `pnpm deploy --prod`; keep the Chrome pin note unchanged.
- **Depends on:** Slice 1 for the shared lockfile refresh and final verification pass.
- **Rollback or stop:** Revert the slice commit to restore the prior image behavior; do not reintroduce an unpinned global install. Stop if `pnpm deploy --prod` cannot carry the local binary or if the image fails `/health`; revise the runtime approach with evidence rather than widening scope.

## Risks and stop points

- Lockfile refresh under a different pnpm version can rewrite unrelated resolutions. Stop if `pnpm-lock.yaml` changes beyond the expected importers and removed versions.
- Removing web dependencies could expose a previously unnoticed dynamic import. The repo-wide source scan plus web build and tests must remain clean before merge.
- Vitest 4 may change diagnostics or behavior in `packages/types`. Fix only failures caused by this alignment and stop for unrelated test failures.
- Docker image builds depend on network access for the base image, apt packages, and the pinned Chrome download. If the local Docker build is blocked by network or infrastructure, record the limitation and still verify the deploy output and local binary; do not weaken the Dockerfile pin to work around it.
- The changed `apps/ingest` paths may trigger the normal dev deploy after merge. The release stage must confirm the deployed ingest revision and `tsx` runtime as the ticket follow-up, and must not create a production tag or deploy production without explicit approval.
- No stop point requires code outside these manifests, lockfile, Dockerfile, and version-baseline docs. Stop and escalate if a web dependency removal requires source changes or if the ingest runtime requires a packaging refactor.

## Open questions

None.
