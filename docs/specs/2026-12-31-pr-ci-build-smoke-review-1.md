---
title: Run production web build and built-server smoke check in PR CI
status: active
date: 2026-12-31
Supersedes: docs/specs/2026-12-31-pr-ci-build-smoke.md
---

# Run production web build and built-server smoke check in PR CI

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/622
- Plan: `docs/plans/2026-12-31-pr-ci-build-smoke.md` (status active; approved by Chris on 2026-12-31 with "Approved!"; plan challenge round 5 pass/proceed confidence 90, 0 findings, 0 missing audits at `docs/reports/challenge-artifact-plan-2026-12-31-pr-ci-build-smoke-round-5.report.json`)
- Review: `docs/reports/review-change-622-round-1.report.json` (partial/revise confidence 90; accepted low findings F1-F3 only). This revision fixes F1 cleanup bounding/signals, F2 preflight test assertions, and F3 success log suppression assertions without changing approved plan behavior or scope.
- Glossary and ADRs: None new. `docs/agents/release.md` remains the release contract; no glossary or ADR changes.

## Change summary

Add a required `build-and-smoke` job to `.github/workflows/ci.yml` and `.github/workflows/main.yml`. The job runs the same production web build and standalone deploy assembly as `Dockerfile`, starts `node server.js` from the assembled output with `NODE_ENV=production`, and verifies `GET /privacy` returns 200 with `Content-Security-Policy` containing `default-src 'self'` and a body containing `Privacy notice`.

Add a shared `scripts/smoke-web-build.sh` and a fixture-based `scripts/lib/smoke-web-build.test.ts`. Add `build-and-smoke` to both workflow `Success` gates, keep `Success` as the sole branch-protection required context, and make `main.yml` `Deploy Web` depend on it. Update `scripts/lib/workflow-boundaries.test.ts` and the release/catalog docs. Do not reintroduce `set-catalog-check` into PR CI, alter `Dockerfile`, change `release.yml` or `deploy-infra.yml`, or change branch protection settings.

## Code touchpoints

### 1. `.github/workflows/ci.yml`

- Insert a new job `build-and-smoke` after `e2e-test` and before `success`, with exactly this behavior:
  - `name: Build and Smoke`, `runs-on: ubuntu-latest`, `timeout-minutes: 15`.
  - Steps in this exact order:
    1. `actions/checkout@v6`
    2. `pnpm/action-setup@v4`
    3. `actions/setup-node@v6` with `node-version: 24` and `cache: 'pnpm'` (same as existing jobs)
    4. unnamed run: `pnpm install --frozen-lockfile`
    5. named `Build production web bundle`:
       - run: `pnpm turbo build --filter=web`
       - env (exact key/value map):
         - `VITE_FIREBASE_API_KEY: ${{ vars.VITE_FIREBASE_API_KEY }}`
         - `VITE_FIREBASE_APP_ID: ${{ vars.VITE_FIREBASE_APP_ID }}`
         - `VITE_FIREBASE_AUTH_DOMAIN: ${{ vars.VITE_FIREBASE_AUTH_DOMAIN }}`
         - `VITE_FIREBASE_PROJECT_ID: ${{ vars.VITE_FIREBASE_PROJECT_ID }}`
    6. named `Prepare standalone deploy output`:
       ```bash
       OUT="$RUNNER_TEMP/web-out"
       test -f apps/web/build/server/index.js
       pnpm --filter web deploy --prod "$OUT"
       cp -r apps/web/build "$OUT/build"
       cp apps/web/server.js "$OUT/server.js"
       ```
    7. named `Smoke test built server`: run `bash scripts/smoke-web-build.sh "$RUNNER_TEMP/web-out"`
- Update `success.needs` to `[typecheck, lint, unit-test, e2e-test, build-and-smoke]`.
- Update the `Check required jobs` shell `if` to add:
  ```bash
             [[ "${{ needs.build-and-smoke.result }}" != "success" ]]; then
  ```
  as the fifth condition after `needs.e2e-test.result`, preserving the existing failure echo and exit 1. Do not add any `needs[job]` loop or any `secrets` reference.

### 2. `.github/workflows/main.yml`

- Add the identical `build-and-smoke` job (same name, timeout, steps, env, and shell) after `e2e-test` and before `detect-changes`. The main workflow job order must be `typecheck`, `lint`, `unit-test`, `e2e-test`, `build-and-smoke`, `detect-changes`, `deploy-infra`, `deploy-web`, `deploy-ingest`, `success`.
- Update `success.needs` to `[typecheck, lint, unit-test, e2e-test, build-and-smoke, deploy-infra, deploy-web, deploy-ingest]`.
- Update main `Check required jobs` shell `if` to add the same `needs.build-and-smoke.result` condition after `needs.e2e-test.result`; keep the existing deploy failure checks unchanged.
- Update `deploy-web.needs` to `[typecheck, lint, unit-test, e2e-test, build-and-smoke, detect-changes, deploy-infra]`.
- Update `deploy-web.if` normalized condition to:
  ```text
  github.ref == 'refs/heads/main' && always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success' && needs.e2e-test.result == 'success' && needs.build-and-smoke.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.web == 'true' || github.event.inputs.deploy_target == 'web' || github.event.inputs.deploy_target == 'all')
  ```
- Do not change `deploy-ingest.needs`, `deploy-ingest.if`, `deploy-infra.needs`, or `deploy-infra.if`.
- Do not add `set-catalog-check` to `main.yml`; leave `.github/workflows/scheduled-checks.yml` unchanged.

### 3. `scripts/smoke-web-build.sh` (new, executable)

Create an executable bash script (`chmod +x`) with `#!/usr/bin/env bash` and `set -euo pipefail`. Interface and behavior:

- Accept exactly one argument: prepared web output directory. Wrong argument count prints `Usage: scripts/smoke-web-build.sh <web-out-dir>` to stderr and exits 2.
- Read optional `SMOKE_PORT` (default `4173`) and `SMOKE_STARTUP_TIMEOUT_SECONDS` (default `30`). These are test isolation overrides; CI passes only the output directory argument and uses defaults.
- Preflight before spawning: require `$out_dir/server.js` and `$out_dir/build/server/index.js`; if either is missing, print a clear error naming the missing path to stderr and exit 1.
- Create a temporary directory with `mktemp -d`; set an EXIT trap that terminates the server process if started and removes the temporary directory, and register INT and TERM traps that exit with 130/143 so the EXIT cleanup runs on cancellation. Cleanup must send SIGTERM, wait at most 2 seconds for the child to exit, then send SIGKILL if it is still alive, followed by `wait`; for example start a background killer subshell `( sleep 2; kill -9 "$pid" 2>/dev/null || true ) &`, `wait "$pid" 2>/dev/null || true`, then kill and wait for the killer if still running. A server that ignores or delays SIGTERM must not hang cleanup. Cleanup must run on success, assertion failure, timeout, early server exit, and INT/TERM signals.
- Start the server from the output directory with `NODE_ENV=production` and `PORT="$SMOKE_PORT"`, using `node server.js`; redirect combined stdout/stderr to a log file in the temp directory. Capture the child PID.
- Poll `GET http://127.0.0.1:$port/privacy` with `curl` using a short per-request timeout (for example 2 seconds) until either:
  - the child process exits early: print a clear early-exit error and the server log to stderr, exit 1; or
  - `curl` gets any HTTP status code `100`-`599`: stop waiting and validate; or
  - the startup timeout expires: print a timeout error and the server log to stderr, exit 1.
- Assertions after an HTTP response:
  1. HTTP status is exactly `200`; otherwise print the status error and server log to stderr, exit 1.
  2. Response headers contain a case-insensitive `Content-Security-Policy` header whose value contains the literal substring `default-src 'self'`; otherwise print a CSP error and server log to stderr, exit 1.
  3. Response body contains the literal text `Privacy notice`; otherwise print a body error and server log to stderr, exit 1.
- On success exit 0. Do not print the server log on success; optionally print one short success line.
- Do not require or reference Firestore, Firebase credentials, or any secret.

### 4. `scripts/lib/smoke-web-build.test.ts` (new)

Use Vitest (`describe`, `it`, `expect`, `afterEach`, `vi`) with `spawnSync("bash", [SCRIPT, ...args], { encoding: "utf8", env, timeout: 10_000 })` against `mkdtempSync` fixtures, following `scripts/lib/release-script.test.ts` and `scripts/lib/release-guard.test.ts`. The run helper accepts an optional `timeoutMs` override (default `10_000`) so the `ignore-term` cleanup test can use `timeoutMs: 5_000` and assert `Date.now() - startedAt < 4_500`, proving the bounded cleanup rather than relying on the shared 10-second timeout. Clean up temp dirs in `afterEach`. All test TypeScript must be lint-clean under `packages/config/eslint.config.js`, which bans `TryStatement`, `ThrowStatement`, and `new Promise`; do not use try/catch, throw, or `new Promise`.

- `freePort()` uses `spawnSync("node", ["-e", "const net=require('node:net');const s=net.createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close();});"], { encoding: "utf8" })`, asserts/returns a positive numeric port from stdout, and uses no `new Promise`, try/catch, or throw in the test file.
- Each fixture creates a fixture root with `mkdtempSync(join(tmpdir(), "smoke-web-build-"))`, a prepared output directory `<root>/out`, a test-owned temp directory `<root>/tmp` via `mkdirSync`, and a facts file path `<root>/facts.json`. The spawned script env sets `TMPDIR=<root>/tmp`, `SMOKE_PORT`, `SMOKE_STARTUP_TIMEOUT_SECONDS`, `STUB_MODE`, `STUB_PID_FILE=<root>/pid`, and `STUB_FACTS_FILE=<root>/facts.json` (merged with `process.env`). After every `spawnSync` that reaches script execution, assert `readdirSync(tmpDir)` is `[]`, proving the script's own `mktemp -d` directory was removed.
- Fixture `server.js` is CommonJS using `node:http` and `node:fs`, reads `STUB_MODE`, `STUB_PID_FILE`, and `STUB_FACTS_FILE` from inherited env, writes its PID to `STUB_PID_FILE`, logs a fixed sentinel line to stderr, listens on `PORT`, and on every request writes JSON to `STUB_FACTS_FILE` with `{ method: req.method, url: req.url, cwd: process.cwd(), nodeEnv: process.env.NODE_ENV }` before responding. If `req.method !== "GET"` or `req.url !== "/privacy"`, respond 404 with body `not found` regardless of mode. Otherwise respond by mode:
  - default/success: 200, header `Content-Security-Policy: default-src 'self'; frame-src 'none'`, body `Privacy notice`
  - `404`: status 404, body `not found`
  - `wrong-body`: 200, valid CSP, body `Nope`
  - `missing-csp`: 200, no CSP header, body `Privacy notice`
  - `wrong-csp`: 200, header `Content-Security-Policy: default-src *`, body `Privacy notice`
  - `exit`: log sentinel and `process.exit(1)` before listen
  - `hang`: write PID and keep process alive without listening (for timeout test)
  - `ignore-term`: install `process.on("SIGTERM", () => {})` and otherwise respond as the success mode, to prove cleanup falls back to SIGKILL within its bounded wait
  - `signal-parent-term`: write PID, listen, and in the listen callback send `process.kill(process.ppid, "SIGTERM")` to the bash script, then respond as success if still alive
  - `signal-parent-int`: write PID, listen, and in the listen callback send `process.kill(process.ppid, "SIGINT")` to the bash script, then respond as success if still alive

Fixtures create `build/server/index.js` unless the test specifically covers its absence. For cleanup assertions, after `spawnSync` returns, read the PID file and use `vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(/ESRCH/), { timeout: 2000, interval: 25 })`; do not wrap `process.kill` in try/catch. No `ThrowStatement` is allowed in the test file itself; assertions use Vitest `expect`.

Success test also asserts `result.stdout` and `result.stderr` do not contain `stub-server-log`, proving the server log is not printed on success. Missing `server.js` test asserts stderr contains `Missing server file` and does not contain `exited before becoming ready`; missing `build/server/index.js` test asserts stderr contains `Missing build server entry` and does not contain `exited before becoming ready`, so both tests distinguish preflight failure from spawn failure.

### 5. `scripts/lib/workflow-boundaries.test.ts`

Update the existing strict assertions without weakening any current check:

- Add a helper `assertBuildAndSmokeJob(job: YamlMap)` or equivalent exact assertions used for both `ci.yml` and `main.yml`: job name `Build and Smoke`, `timeout-minutes` 15, step uses `[actions/checkout@v6, pnpm/action-setup@v4, actions/setup-node@v6]`, unnamed runs `["pnpm install --frozen-lockfile"]`, exact step sequence:
  ```text
  uses:actions/checkout@v6
  uses:pnpm/action-setup@v4
  uses:actions/setup-node@v6
  run:pnpm install --frozen-lockfile
  name:Build production web bundle
  name:Prepare standalone deploy output
  name:Smoke test built server
  ```
  plus exact run shells and env map (the four public Vite vars) from touchpoint 1.
- Extend `ALLOWED_STEP_ENVS["ci.yml"]` and `ALLOWED_STEP_ENVS["main.yml"]` with `build-and-smoke` -> `Build production web bundle` -> the exact four `VITE_FIREBASE_*` entries.
- Update `ci.yml` job list assertion to `["typecheck", "lint", "unit-test", "e2e-test", "build-and-smoke", "success"]`; call the helper; keep `assertNoSecrets(doc)` and the no-content-E2E/deploy assertions.
- Update `main.yml` job list assertion to include `build-and-smoke` between `e2e-test` and `detect-changes`; call the helper; keep existing secret/content assertions.
- Update `ci` `Success` needs expectation to `["typecheck", "lint", "unit-test", "e2e-test", "build-and-smoke"]` and exact shell expectation to add the build-and-smoke result check line.
- Update `main` `Success` needs expectation to include `build-and-smoke` after `e2e-test` before `deploy-infra`; exact shell expectation to add the build-and-smoke result check line.
- Update `deploy-web` needs expectation to `["typecheck", "lint", "unit-test", "e2e-test", "build-and-smoke", "detect-changes", "deploy-infra"]` and `ALLOWED_JOB_IFS["main.yml"]["deploy-web"]` to the exact condition in touchpoint 2; keep exact unchanged assertions for `deploy-ingest` and `deploy-infra`.
- Keep all five existing test names or add equivalent tests; do not remove strict YAML parsing, allowed condition/env guards, or no-secrets checks.

### 6. Docs updates

- `docs/agents/release.md` lines 19-22: replace the single "CI on `main` runs..." bullet with statements that:
  - PR CI (`ci.yml`) runs typecheck, lint, unit tests, emulator E2E, and the production web build plus built-server smoke check, with `Success` as the required branch-protection check.
  - Main CI (`main.yml`) runs the same checks including real-dev content E2E and the web build/smoke, then change-detected deploy jobs `Deploy Web` (`pokedojo-web-dev`), `Deploy Ingest` (`pokedojo-ingest`), and `Deploy Infra` (`pulumi up --stack dev`); `Deploy Web` depends on the build/smoke job; deploy jobs and manual deploy dispatch only run on `refs/heads/main`.
  - Catalog drift (`set-catalog-check`) requires Firestore credentials and runs only in the daily `scheduled-checks.yml` workflow, not PR CI or the `Success` branch-protection requirement.
- `docs/agents/image-cdn.md` lines 113-117: change the phrase "CI (`set-catalog-check`) fails" to name the scheduled `scheduled-checks.yml` `set-catalog-check` job failing, so it matches the actual workflow.
- Do not change release commands, tag guidance, production environment rules, or other docs.

## Data and interface shapes

- Workflow job contract:
  - PR `ci.yml` jobs: `typecheck`, `lint`, `unit-test`, `e2e-test`, `build-and-smoke`, `success`.
  - PR `Success` gate requires results of all five preceding jobs; branch protection continues to require only `Success`.
  - Main `main.yml` jobs include `build-and-smoke`; main `Success` requires it; `Deploy Web` requires it while `Deploy Ingest` and `Deploy Infra` keep existing needs and conditions.
  - Build job public env shape: four keys `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` sourced from `${{ vars.* }}`. No `secrets.*` in `ci.yml`.
  - Smoke script contract: one arg `<web-out-dir>`; optional env `SMOKE_PORT` (default 4173) and `SMOKE_STARTUP_TIMEOUT_SECONDS` (default 30); HTTP request `GET http://127.0.0.1:$port/privacy`; expected status 200; case-insensitive `Content-Security-Policy` header containing `default-src 'self'`; body containing `Privacy notice`.
  - Smoke script exit codes: 0 success; 1 missing output, early server exit, startup timeout, non-200 status, CSP failure, or body failure; 2 wrong argument count. Failure output includes the captured server log on stderr.
  - Smoke script cleanup contract: registers EXIT cleanup plus INT (exit 130) and TERM (exit 143) handlers; cleanup sends SIGTERM, waits up to 2 seconds, sends SIGKILL if the child is still alive, waits for the child, and removes the temp directory.
- No data model, schema, API payload, dependency, lockfile, or generated-file change.

## Test cases

1. `smoke-web-build.test.ts`: success fixture returns 200 with CSP containing `default-src 'self'` and body `Privacy notice`; script exits 0; facts JSON proves `method: "GET"`, `url: "/privacy"`, `nodeEnv: "production"`, and `realpathSync(cwd)` equals `realpathSync(outDir)`; neither stdout nor stderr contains `stub-server-log`; child PID from stub is no longer alive after the script exits; `readdirSync(tmpDir)` is `[]`. Fails before implementation because script and test do not exist.
2. `smoke-web-build.test.ts`: 404 fixture returns HTTP 404 for `/privacy`; script exits 1, stderr includes the stub server log sentinel and a non-200/status message, child is terminated, and `tmpDir` is empty. Fails before because no script.
3. `smoke-web-build.test.ts`: `wrong-body` fixture returns 200 and valid CSP with body `Nope`; script exits 1, stderr includes sentinel and body assertion message, and `tmpDir` is empty. Fails before because no script.
4. `smoke-web-build.test.ts`: `missing-csp` fixture omits the CSP header; script exits 1, stderr includes sentinel and CSP assertion message, and `tmpDir` is empty. Fails before because no script.
5. `smoke-web-build.test.ts`: `wrong-csp` fixture returns `Content-Security-Policy: default-src *`; script exits 1, stderr includes sentinel and CSP assertion message, and `tmpDir` is empty. Fails before because no script.
6. `smoke-web-build.test.ts`: fixture directory missing `server.js`; script exits 1 before spawning and stderr contains `Missing server file` and does not contain `exited before becoming ready`; no PID file created and `tmpDir` is empty. Fails before because no script.
7. `smoke-web-build.test.ts`: fixture with `server.js` but missing `build/server/index.js`; script exits 1 before spawning and stderr contains `Missing build server entry` and does not contain `exited before becoming ready`; no PID file created and `tmpDir` is empty. Fails before because no script.
8. `smoke-web-build.test.ts`: `exit` fixture exits 1 immediately; script exits 1 promptly (well before startup timeout), stderr includes the server log sentinel and early-exit message, no child remains, and `tmpDir` is empty. Fails before because no script.
9. `smoke-web-build.test.ts`: `hang` fixture never listens, with `SMOKE_STARTUP_TIMEOUT_SECONDS=1`; script exits 1 after timeout, stderr includes sentinel and timeout message, child PID is terminated, and `tmpDir` is empty. Fails before because no script.
10. `smoke-web-build.test.ts`: invoking script with zero or two arguments exits 2 and stderr contains `Usage: scripts/smoke-web-build.sh <web-out-dir>`. Fails before because no script.
11. `smoke-web-build.test.ts`: `ignore-term` fixture installs a SIGTERM handler that ignores termination and otherwise responds as success; run with `timeoutMs: 5_000`, script exits 0, elapsed time is under 4_500 ms, child PID is no longer alive, and `tmpDir` is empty. Fails on a cleanup with unbounded SIGTERM wait or a cleanup delay over the bound.
12. `smoke-web-build.test.ts`: `signal-parent-term` fixture sends SIGTERM to the script from the child's listen callback; script exits 143, child PID is no longer alive, and `tmpDir` is empty. Fails on a script without the TERM trap or cleanup.
13. `smoke-web-build.test.ts`: `signal-parent-int` fixture sends SIGINT to the script from the child's listen callback; script exits 130, child PID is no longer alive, and `tmpDir` is empty. Fails on a script without the INT trap or cleanup.
14. `workflow-boundaries.test.ts` PR workflow test: asserts exact PR job list with `build-and-smoke`, exact build job steps/env/shells via helper, `assertNoSecrets` still passes, and existing no-content-E2E/deploy checks still pass. Fails before because `ci.yml` has no build job and job list lacks `build-and-smoke`.
15. `workflow-boundaries.test.ts` main workflow test: asserts exact main job list and exact build-and-smoke steps/env via helper; keeps Firestore secret/content E2E assertions confined to main/e2e. Fails before because `main.yml` has no build job and job list lacks `build-and-smoke`.
16. `workflow-boundaries.test.ts` Success/deploy test: asserts PR `Success` needs includes `build-and-smoke` and exact shell fails when `needs.build-and-smoke.result != "success"`; main `Success` needs/shell includes it; `Deploy Web` needs includes it and `if` requires `needs.build-and-smoke.result == 'success'`; `Deploy Ingest` and `Deploy Infra` needs/if remain exact. Fails before because existing assertions expect no build job.

## Verification commands

Run from `.worktrees/fix-622-pr-ci-build-smoke` after implementation:

1. Targeted tests:
   ```bash
   pnpm --filter @pokedojo/scripts exec vitest run lib/smoke-web-build.test.ts lib/workflow-boundaries.test.ts
   ```
   Expected: both files pass; smoke test file has 13 tests, workflow-boundaries has its 5 existing tests (updated assertions) and any helper tests; no failures.
2. Local production build, deploy assembly, and positive smoke:
   ```bash
   pnpm install --frozen-lockfile
   pnpm turbo build --filter=web
   rm -rf /tmp/p622-out
   pnpm --filter web deploy --prod /tmp/p622-out
   cp -r apps/web/build /tmp/p622-out/build
   cp apps/web/server.js /tmp/p622-out/server.js
   bash scripts/smoke-web-build.sh /tmp/p622-out
   ```
   Expected: exit 0; `/privacy` returns 200 with CSP `default-src 'self'` and body `Privacy notice`; no lingering server process.
3. Repository checks:
   ```bash
   pnpm lint
   pnpm typecheck
   pnpm test
   ```
   Expected: all pass. `pnpm test` includes the 13 new fixture smoke tests and the updated workflow boundary tests.
4. Runtime PR gate verification after opening the implementation PR:
   - Inspect `gh pr checks <pr-number>`: `Build and Smoke` and `Success` pass and `Success` is the sole required context.
   - Push a temporary commit calling `process.exit(1)` in `apps/web/server.js` when `NODE_ENV === "production"` before listen; confirm `Build and Smoke` and `Success` fail while `Type Check`, `Lint`, `Unit Tests`, and `E2E Tests` stay green; revert the temporary commit and confirm all checks pass on final head. Record both run URLs in ticket Manual QA.
5. Post-merge verification:
   - Inspect the `main` push run for the #622 merge with `gh run list --branch main --limit 1` and `gh run view <run-id>`: `Build and Smoke` and `Success` pass; deploy jobs are skipped by design because Slice 1 touches only workflow/script/test/docs paths, none matching `detect-changes` filters.
   - Verify deploy behavior on the next merged PR that matches a deploy filter or an intentional `deploy_target` dispatch, per ticket follow-up. Do not treat `workflow_dispatch` with `deploy_target: none` as a no-deploy check because `dorny/paths-filter` can report changes from the last commit when `before` is missing.

## Docs and generated updates

- Update `docs/agents/release.md` and `docs/agents/image-cdn.md` as described in touchpoint 6.
- No generated files, migrations, glossary terms, or ADRs.

## Rollback and stop points

- Rollback: revert the single implementation commit; it restores workflows, smoke script, tests, and docs with no runtime state or data change.
- Stop and return to planning if the production build or `/privacy` smoke requires secrets or Firestore, if a smoke check proves flaky or unbounded, if fixture tests cannot isolate ports or reliably terminate child processes, if the smoke job would change the required `Success` context, if `Deploy Web` needs/condition changes affect ingest/infra gating, or if the strict workflow YAML guard cannot express the new job without weakening secret or condition guards.
- Stop and escalate if local build/smoke, fixture smoke tests, or runtime PR gate verification fail for reasons that require changing production code or secrets outside this spec.

## Open gaps

None. All behavior and scope decisions are settled in the approved plan.
