---
title: Run production web build and built-server smoke check in PR CI
status: active
date: 2026-12-31
---

# Run production web build and built-server smoke check in PR CI

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/622
- Worktree branch: `fix/622-pr-ci-build-smoke`
- Worktree path: `.worktrees/fix-622-pr-ci-build-smoke`
- Problem: PR CI runs typecheck, lint, unit tests, emulator E2E, and a required `Success` gate, but never runs the production web build. `pnpm turbo build --filter=web` and the standalone deploy assembly run only inside `Dockerfile` during `deploy-web` after merge, while E2E starts the Vite dev server. A route split, SSR bundle failure, missing `build/server/index.js`, or server startup failure can merge to `main` and fail only in deployment.
- Intended outcome: pull requests run the same production web build and standalone deploy assembly as `Dockerfile`, start the built server, and smoke-check a real SSR route. The build-and-smoke job is required by the `Success` gate, so branch protection continues to block merge on it without changing the required check context. Catalog drift stays a separately documented scheduled check because it needs Firestore credentials and PR CI is secret-free since #631. The dead `needs[job].result` loop from the original audit finding was already removed by #631; the new gate must not reintroduce it.
- Done criteria: PR CI has a `Build and Smoke` job gated by the required `Success` job, with `Success` remaining the sole branch-protection required context; the job runs the Dockerfile production build and deploy assembly, starts `node server.js` with production settings, and verifies `/privacy` returns 200 with the root CSP header and page content; `ci.yml` remains secret-free; `main.yml` mirrors the check and blocks `Deploy Web` on it; `scripts/lib/smoke-web-build.test.ts` and `scripts/lib/workflow-boundaries.test.ts` guard the smoke script behavior and the new jobs, env, success gates, and deploy dependency; docs state where the build/smoke and catalog checks run; `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass locally; the first PR run shows `Build and Smoke` and `Success` passing, and a controlled failing `Build and Smoke` run makes `Success` fail.

## Scope and non-goals

In scope:

- Add a `build-and-smoke` job to `.github/workflows/ci.yml` and `.github/workflows/main.yml`, with identical build, prepare, and smoke steps.
- Add a shared `scripts/smoke-web-build.sh` that starts the prepared standalone server in production mode, waits for readiness, checks `GET /privacy`, verifies status 200, the `Content-Security-Policy` header, and body text, then stops the server and prints its log on failure. The script accepts an output directory and optional `SMOKE_PORT` (default 4173) and `SMOKE_STARTUP_TIMEOUT_SECONDS` (default 30) environment overrides for isolated tests.
- Add `scripts/lib/smoke-web-build.test.ts`, a fixture-based Vitest test that spawns the bash script against temporary output directories containing small Node `server.js` stubs. Tests cover success (200, CSP header containing `default-src 'self'`, `Privacy notice`), 404/wrong-route behavior, wrong body text, missing CSP header, CSP header present with a wrong value such as `default-src *`, missing `server.js`/build output, early server exit, startup timeout, printed server log, and child-process cleanup.
- Add `build-and-smoke` to both workflow `Success` gates and to `main.yml` `deploy-web` needs/result check so a failing web smoke blocks dev web deployment.
- Extend `scripts/lib/workflow-boundaries.test.ts` to assert the new job in `ci.yml` and `main.yml`, its exact steps and public Vite env, the updated `Success` gates and `deploy-web` dependency, and that `ci.yml` remains secret-free.
- Update `docs/agents/release.md` so it states PR and main CI include the production web build and built-server smoke check, and that `set-catalog-check` is a scheduled Firestore-backed check outside PR branch protection. Update `docs/agents/image-cdn.md` so it says the scheduled workflow runs the catalog drift check.
- Provide reproducible local verification for the build, deploy assembly, and smoke script before opening the PR, plus runtime PR and main workflow verification after opening and merging.

Non-goals:

- No branch protection settings change. The required status check stays `Success`; the new job is enforced through the `Success` gate.
- No `set-catalog-check` in PR CI, main CI, or branch protection. #631 intentionally moved that secret-backed job to `scheduled-checks.yml`; PR CI must remain secret-free for forks.
- No change to `release.yml`, `deploy-infra.yml`, `scheduled-checks.yml`, release tagging, deployment steps, WIF/IAM, or production environment settings.
- No change to `Dockerfile` itself. CI mirrors its build and assembly commands; if those commands change, the Dockerfile remains the source of truth.
- No change to Playwright E2E setup, routes, or feature flags. `/privacy` is an existing SSR route with no loader or Firestore dependency.
- No new runtime dependency, test framework, action, or reusable workflow file. The smoke script uses bash and `curl`, already present on GitHub-hosted runners.

## Behavior and systems model

Actors and triggers:

- A pull request to `main` runs `.github/workflows/ci.yml` only. The new `build-and-smoke` job runs on `ubuntu-latest` with a bounded timeout, reads no secrets, and uses the same `actions/checkout@v6`, `pnpm/action-setup@v4`, and `actions/setup-node@v6` setup as the other check jobs.
  - Install with `pnpm install --frozen-lockfile`.
  - Run `pnpm turbo build --filter=web` with the public `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_AUTH_DOMAIN`, and `VITE_FIREBASE_PROJECT_ID` repository variables, matching the `Dockerfile` build args and env.
  - Verify `apps/web/build/server/index.js` exists, run `pnpm --filter web deploy --prod "$RUNNER_TEMP/web-out"`, and copy `apps/web/build` and `apps/web/server.js` into the output directory exactly as `Dockerfile` lines 21-27 do.
  - Run `bash scripts/smoke-web-build.sh "$RUNNER_TEMP/web-out"`, which checks the output has `server.js` and `build/server/index.js`, starts `node server.js` in that directory with `NODE_ENV=production` on a local port (`SMOKE_PORT` override for tests, default 4173), detects early child exit, polls `GET /privacy` until the server is ready or `SMOKE_STARTUP_TIMEOUT_SECONDS` (default 30) expires, asserts status 200, a `Content-Security-Policy` response header containing `default-src 'self'`, and response body containing `Privacy notice`, prints the captured server log on failure, and always terminates the server.
- `ci.yml` `Success` gate needs `build-and-smoke` in addition to `typecheck`, `lint`, `unit-test`, and `e2e-test`, and fails unless its result is `success`. Branch protection continues to require the `Success` context, so a failing build or smoke check blocks merge.
- A push to `main` or a `main.yml` `workflow_dispatch` runs the same `build-and-smoke` job in `.github/workflows/main.yml`. Main `Success` requires its result. `deploy-web` adds `build-and-smoke` to its needs and requires its result to be `success`; `deploy-ingest` and `deploy-infra` keep their existing needs and do not depend on the web build. Manual dispatch with `deploy_target: none` runs the build and smoke check, but does not guarantee no deploy: the deploy conditions also OR `detect-changes` outputs, and `dorny/paths-filter` on `workflow_dispatch` can detect changes when a `before` commit is missing. Use the merged push run, not a `none` dispatch, for deploy confirmation.
- A fork PR runs the same secret-free workflow. Repository variables may be empty, but the build still produces and smokes the bundle because `/privacy` does not read Firebase or Firestore configuration; no credential or secret is required.

Failure and recovery paths:

- TypeScript or Vite/React Router build failure makes `build-and-smoke` fail, which makes PR `Success` fail and blocks merge.
- Missing `apps/web/build/server/index.js`, `pnpm deploy` failure, or copy failure makes the job fail before smoke.
- Server exit, listen timeout, non-200 response, missing CSP header, or missing `Privacy notice` text makes the smoke script exit non-zero, print the captured server log, and fail the job. The script trap stops the server on every exit path.
- A failed `build-and-smoke` on `main` makes main `Success` fail and skips `deploy-web`; `deploy-ingest` and `deploy-infra` still follow their existing gating. A failed check on a PR leaves no deploy path because PR workflow contains no deploy jobs.
- Reverting the single implementation commit restores the prior workflows, docs, and test. No data, infrastructure, or deployed runtime state changes.

## Approach and tradeoffs

Chosen approach: mirror the Dockerfile production build and standalone assembly in a new `build-and-smoke` job in both `ci.yml` and `main.yml`, share one bash smoke script, and require the job through the existing `Success` gates.

Why it fits:

- Running `pnpm turbo build --filter=web` plus `pnpm --filter web deploy --prod` and the exact copy layout exercises the same server entry, client assets, and production dependencies that `Dockerfile` puts in the runner image.
- Starting `node server.js` from the prepared output catches server start and module resolution failures that neither typecheck nor Vite dev-server E2E catches.
- `/privacy` is an existing SSR route with no loader or data dependency, so it renders without Firestore credentials and exercises both the built React Router handler and root document headers. The plan was checked locally: a no-env production build, deploy assembly, and server start returned 200 for `/privacy` with CSP headers and `Privacy notice`, and 200 for `/` and `/robots.txt`.
- Keeping `Success` as the branch-protection context avoids a GitHub settings change and keeps the job required through the existing gate.
- Keeping PR CI secret-free preserves the #631 fork-safe boundary. Catalog drift cannot join PR CI without reintroducing a Firestore secret; documenting it as a scheduled separate check is the ticket's allowed alternative.

Tradeoffs and risks:

- `build-and-smoke` duplicates work already done by E2E (which builds nothing) and by `deploy-web` (Docker build), adding a few minutes on PR and main runs. The job is bounded and runs in parallel with existing checks.
- The Vite Firebase values in PR CI come from repository variables. If they are absent, the build still succeeds with empty public values and the smoke route does not depend on them, but the bundle would not have production Firebase config. This is acceptable for a build/smoke check and does not affect the Docker-built deployment image.
- The smoke script binds a local port and uses `curl`; a stale process or port collision is bounded by an explicit port override and cleanup trap. A single route smoke cannot prove every route works; it proves the production server boots and renders an SSR document.
- Duplicating job definitions in `ci.yml` and `main.yml` follows the current repo pattern from #631 and avoids a shared workflow file with cross-workflow coupling. The shared smoke script keeps behavior identical.

## Decisions

Settled with the human on 2026-12-31 (from approved #631 plan decisions carried into this ticket):

- **Keep PR CI secret-free; do not put `set-catalog-check` back into PR CI.** #631 moved the Firestore-backed catalog check to `scheduled-checks.yml` and kept PR CI fork-safe. This plan documents the catalog check as a separate scheduled check rather than a PR required check and does not change the Firestore secret boundary.
- **Keep branch protection context `Success`.** The existing required check remains the single gate; `build-and-smoke` is required by adding it to the `Success` gate instead of creating a new required check.

Recorded by the agent (routine and reversible):

- **Mirror `build-and-smoke` in `main.yml` and require it for `deploy-web`.** Main CI should check the production web build before deploying, and a web smoke failure should block `Deploy Web` while leaving ingest and infra deploy gating unchanged. `Deploy Infra` and `Deploy Ingest` remain independent of the web build, matching the existing e2e-only web coupling.
- **Use `/privacy` as the smoke route.** It is an existing SSR route at `apps/web/app/routes/privacy.tsx` with no loader, action, or Firestore access; the root loader uses only in-process OpenFeature defaults. It checks server rendering and root headers without credentials.
- **Share the smoke behavior in `scripts/smoke-web-build.sh` and test it with fixtures.** Both workflows call the same script so the readiness, assertion, logging, and cleanup logic cannot drift. `SMOKE_PORT` and `SMOKE_STARTUP_TIMEOUT_SECONDS` stay test-only overrides; CI uses the defaults and always checks the hardcoded `/privacy` route. `scripts/lib/smoke-web-build.test.ts` follows the temp-fixture spawn pattern in `scripts/lib/release-script.test.ts` and `scripts/lib/release-guard.test.ts` so `pnpm test` exercises success, failure, log, timeout, and cleanup paths.
- **Use public Vite repository variables in the build step.** `Dockerfile` bakes the same public Firebase config into the client bundle; PR CI can read non-secret `vars` without violating the secret-free boundary.
- **Keep `Dockerfile` unchanged and mirror its commands in CI.** `Dockerfile` lines 21-27 stay the source of truth; CI expresses the same build (`pnpm turbo build --filter=web`), output existence check, deploy assembly (`pnpm --filter web deploy --prod`), and copy steps using `RUNNER_TEMP`.
- **No new glossary term or ADR.** The change is a reversible CI wiring update within the existing release contract; `docs/agents/release.md` is updated instead.

## Rejected alternatives

- **Add `set-catalog-check` back to PR CI to satisfy the original ticket wording.** It requires `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64`, which forks do not receive, and #631 explicitly made PR CI secret-free. The ticket allows documenting the catalog requirement separately; docs update does that.
- **Run only `pnpm turbo build --filter=web` without `pnpm deploy` and server start.** This catches bundling but not missing runtime dependencies, standalone assembly, or `server.js` startup; the ticket asks for a smoke check of the built server.
- **Smoke `node apps/web/server.js` from the repo root.** `apps/web/server.js` resolves static paths (`build/client/...`) relative to the process working directory, so only running from the assembled output directory matches the container. Preparing `$RUNNER_TEMP/web-out` matches the Docker runner layout.
- **Smoke `/` or a Firestore-backed route.** `/` renders and returns 200 locally, but `/privacy` is a smaller, static SSR route with a stable body assertion and no data dependency, making it less brittle and credential-free.
- **Add a reusable workflow or composite action for build/smoke.** #631 deliberately kept check jobs inline in `ci.yml` and `main.yml` with strict workflow-boundary tests; a shared script captures the logic without adding a new workflow file or action trust boundary.
- **Gate `deploy-ingest` and `deploy-infra` on the web build.** Those services are independent of the web bundle; preserving existing deploy gating avoids scope creep and matches existing e2e-only gating for `deploy-web`.
- **Add build/smoke to `release.yml`.** Tags are cut from commits already merged through PR and main checks; release already builds the production Docker image. This ticket stays focused on PR CI parity and main CI.

## Repo facts

- `.github/workflows/ci.yml` triggers only on `pull_request` to `main` (lines 1-5) and has jobs `typecheck`, `lint`, `unit-test`, `e2e-test`, and `success`. `success` needs `[typecheck, lint, unit-test, e2e-test]` and checks those four results (lines 95-111). It has no dead dynamic-`needs` loop; #631 removed it.
- `.github/workflows/main.yml` triggers on `push` main and `workflow_dispatch` with `deploy_target` choices `none`, `all`, `infra`, `web`, `ingest` (lines 1-18). Check jobs run typecheck, lint, unit-test, and e2e-test with Firestore-backed content E2E (lines 24-121). `deploy-web` needs `[typecheck, lint, unit-test, e2e-test, detect-changes, deploy-infra]` (line 203); main `success` needs those checks plus three deploy jobs (line 276) and checks required job results at lines 280-296. Deploy conditions at lines 155-160, 204-209, and 243-248 OR `deploy_target` with `needs.detect-changes.outputs.*`; `dorny/paths-filter@v3` at lines 134-149 logs "before field is missing in event payload - changes will be detected from last commit" on `workflow_dispatch` (observed in the Detect Changes job of run 53041513769), so `deploy_target: none` does not guarantee no deploy when that last commit matches a filter.
- `.github/workflows/scheduled-checks.yml` runs `set-catalog-check` only on `schedule` cron `17 9 * * *` and reads `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64`; it is not in PR or main CI.
- `gh api repos/cdierkens/pokedojo/branches/main/protection` on 2026-12-31 reports required status check context `Success` with strict false and enforce_admins false. No separate `set-catalog-check` required context exists.
- `Dockerfile` lines 9-27 install with `pnpm install --frozen-lockfile`, pass public `VITE_FIREBASE_*` build args as env, run `pnpm turbo build --filter=web`, check `apps/web/build/server/index.js`, run `pnpm --filter web deploy --prod /app/out`, then copy `apps/web/build` and `apps/web/server.js` into the output. Lines 29-37 run `node server.js` with `NODE_ENV=production` and `PORT=8080`.
- `apps/web/server.js` imports `./build/server/index.js`, serves `build/client/assets` and `build/client` relative to cwd, listens on `PORT ?? 3000`, and uses `createRequestHandler` with the built server bundle and `process.env.NODE_ENV`.
- `apps/web/app/routes/privacy.tsx` has no loader or action and renders static JSX including `Privacy notice`. The root route `apps/web/app/root.tsx` headers include `Content-Security-Policy` with `default-src 'self'` and other security headers; its loader calls `getVisibleNavItems`, which uses the in-process OpenFeature in-memory provider in `apps/web/app/lib/feature-flags.server.ts`.
- Local planning check on 2026-12-31 in this worktree: `pnpm turbo build --filter=web` succeeded; `pnpm --filter web deploy --prod /tmp/p622-out` plus copying `build` and `server.js` produced a runnable output; `NODE_ENV=production PORT=4177 node server.js` served `/privacy` 200 with CSP header and `Privacy notice` body, and `/` and `/robots.txt` 200 without credentials.
- `scripts/lib/workflow-boundaries.test.ts` parses all five workflow YAML files with strict `yaml` parsing and fails on extra triggers, conditions, env, shell defaults, or changed step sequences. It currently asserts exact `ci.yml` jobs `[typecheck, lint, unit-test, e2e-test, success]`, exact `main.yml` jobs including deploy jobs, exact `Success` needs and shell bodies, and exact `deploy-web` needs/if. The `yaml` dependency was added by #631; after syncing this worktree, `pnpm install --frozen-lockfile` was required and the 5 existing boundary tests pass.
- `docs/agents/release.md` lines 19-22 document CI on `main` as typecheck, lint, unit tests, E2E, then change-detected deploy jobs; they do not mention the production build or smoke check. `docs/agents/image-cdn.md` lines 113-117 say CI (`set-catalog-check`) fails on catalog drift without naming the scheduled workflow. `docs/infrastructure.md` lines 124 and 132 already name `scheduled-checks.yml` `set-catalog-check` as the catalog consumer.
- `scripts/` contains bash operational scripts such as `scripts/cloud-run-images.sh`, `scripts/release-guard.sh`, and `scripts/with-firebase-emulators.sh`; `apps/web/scripts` contains `.mts` scripts ignored by some script lint rules. A bash script under `scripts/` matches repo conventions for shell checks. `scripts/lib/release-script.test.ts` and `scripts/lib/release-guard.test.ts` spawn bash scripts with `spawnSync` against `mkdtempSync` fixtures, giving a direct pattern for `scripts/lib/smoke-web-build.test.ts`.
- Test baseline: `pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts` passes 5 tests after `pnpm install --frozen-lockfile`; the worktree is at `origin/main` `75b26335fde5ab88b13c264e7f88e83fdf02f596`.

## Planning lenses

- **Lenses:** API (CI workflow job, secret, required-check, and deploy-gate contracts plus the built-server HTTP smoke contract for `GET /privacy`). UI and data lenses are not selected because the change adds no UI, persistence schema, migration, or data path; it only uses an existing static SSR route as a smoke target.
- **Reused pieces:** existing checkout/setup/install steps and `Success` gate pattern in `.github/workflows/ci.yml` and `.github/workflows/main.yml`; Dockerfile build and assembly commands at `Dockerfile:21-27`; production server `apps/web/server.js`; root security headers and static `/privacy` route at `apps/web/app/root.tsx` and `apps/web/app/routes/privacy.tsx`; shell script style in `scripts/cloud-run-images.sh`; strict workflow guard in `scripts/lib/workflow-boundaries.test.ts`; release and catalog docs in `docs/agents/release.md` and `docs/agents/image-cdn.md`.
- **Missing shared pieces:** `scripts/smoke-web-build.sh` is a new shared smoke script used by both `ci.yml` and `main.yml`, and `scripts/lib/smoke-web-build.test.ts` is its fixture-based test, both mapped to Slice 1. No new workflow abstraction, schema, or dependency is introduced.

## Slices

### Slice 1: Add production build and server smoke to PR and main CI

- **Value:** Every PR and main run proves the production web bundle builds, assembles like the Docker image, starts `node server.js`, and renders the `/privacy` SSR route before merge or dev deployment. The secret-free fork boundary and release gating stay intact.
- **Scope:** add `scripts/smoke-web-build.sh` and `scripts/lib/smoke-web-build.test.ts`; add `build-and-smoke` job to `.github/workflows/ci.yml` and `.github/workflows/main.yml` with checkout, pnpm/node setup, install, production build using public Vite vars, standalone deploy assembly in `$RUNNER_TEMP/web-out`, and smoke script invocation; add job to both `Success` needs/result checks; add job to `main.yml` `deploy-web` needs/result condition; update `scripts/lib/workflow-boundaries.test.ts`; update `docs/agents/release.md` and `docs/agents/image-cdn.md`.
- **Behavior and failure paths:** as described in Behavior and systems model, including secret-free PR CI, fork variable fallback, build/deploy/copy failures, smoke readiness/timeout/assertion failures with log output and cleanup, main `Success` and `Deploy Web` blocking, and unaffected `Deploy Ingest`/`Deploy Infra`.
- **Acceptance criteria:** PR workflow has jobs `[typecheck, lint, unit-test, e2e-test, build-and-smoke, success]` and `Success` fails unless all five results are `success`; main workflow has `build-and-smoke`, main `Success` checks it, `Deploy Web` needs it and requires its success, and `Deploy Ingest`/`Deploy Infra` needs are unchanged; `ci.yml` contains no `secrets` references; `scripts/smoke-web-build.sh` exits 0 against a locally prepared production output and exits non-zero with server log when the target route is wrong, the CSP header is missing or lacks `default-src 'self'`, the body text is wrong, or the output is missing; `scripts/lib/smoke-web-build.test.ts` passes all fixture success and failure cases with no lingering child process; docs state the build/smoke and scheduled catalog behavior; `pnpm --filter @pokedojo/scripts exec vitest run lib/smoke-web-build.test.ts lib/workflow-boundaries.test.ts`, `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass.
- **Verification:**
  - `pnpm install --frozen-lockfile`
  - `pnpm --filter @pokedojo/scripts exec vitest run lib/smoke-web-build.test.ts lib/workflow-boundaries.test.ts`
  - `pnpm turbo build --filter=web` with the four public Vite vars (or empty values locally), followed by `pnpm --filter web deploy --prod /tmp/p622-out`, copy `apps/web/build` and `apps/web/server.js`, and `bash scripts/smoke-web-build.sh /tmp/p622-out`.
  - The committed fixture test covers success, 404/wrong-route, wrong body, missing CSP, wrong CSP value lacking `default-src 'self'`, missing `server.js`/build output, early server exit, startup timeout, printed server log, and child-process cleanup, so the negative paths are reproducible rather than ad hoc.
  - `pnpm lint && pnpm typecheck && pnpm test`
  - Parse all workflow YAML files statically through the boundary test; check `ci.yml` contains no `secrets` string and `main.yml` deploy needs match expectations.
  - After opening the implementation PR, inspect `gh pr checks <pr-number>`: `Build and Smoke` and `Success` pass and `Success` is the sole required check context. To prove runtime gate behavior without failing other jobs, push a temporary commit that makes the production server fail only at startup in `apps/web/server.js` (for example, call `process.exit(1)` before listen when `NODE_ENV === "production"`, a lint-clean change that other check jobs do not exercise), so Type Check, Lint, Unit Tests, and E2E stay green while `Build and Smoke` and `Success` fail on that PR head; then revert the temporary change and confirm all checks pass on the final head. Record both runs in ticket Manual QA.
  - After merge, inspect the `main` push run with `gh run list --branch main --limit 1` and `gh run view <run-id>`: confirm `Build and Smoke` and `Success` pass. Because Slice 1 changes only workflow, script, test, and docs paths, none match the `detect-changes` filters, so the #622 merge run skips deploy jobs by design; verify deploy behavior on the next merged PR that matches a deploy filter or an intentional `deploy_target` dispatch, per the ticket follow-up. Do not use `workflow_dispatch` with `deploy_target: none` as a no-deploy check because `detect-changes` can still enable deploys on dispatch.
- **Docs updates:** `docs/agents/release.md` for PR/main CI build and smoke checks and the separate scheduled catalog drift check; `docs/agents/image-cdn.md` for scheduled `set-catalog-check` wording. No glossary or ADR changes.
- **Depends on:** none.
- **Rollback or stop:** revert the single commit to restore workflows, docs, scripts, and tests. Stop if the production build cannot run without a secret, if `/privacy` needs Firestore or external credentials, if a smoke check proves flaky or unbounded, if adding `build-and-smoke` changes the required `Success` context or deploy conditions unexpectedly, if the fixture smoke tests cannot isolate a port or terminate the stub process reliably, or if the strict workflow YAML test cannot express the new job without weakening secret/condition guards.

## Risks and stop points

- **Smoke route dependence:** `/privacy` could later gain a loader or data dependency. The script fails loudly if the route stops returning 200 or the expected content; any future route change should keep a credential-free smoke route or update the script deliberately.
- **Server lifecycle cleanup:** a failed start could leave a process behind or hang CI. The script uses a bounded readiness timeout, captures logs, and an EXIT trap to terminate and wait; the workflow has a job timeout.
- **Public Vite variables absent in forks:** the build may bundle empty Firebase config; this does not affect the smoke route or the Docker-built deployment image. The workflow remains secret-free.
- **Smoke script test flakiness:** fixture tests bind local ports. Each test picks a free port through an ephemeral listen close and passes `SMOKE_PORT`; stubs write their PID so tests can assert cleanup, and a short `SMOKE_STARTUP_TIMEOUT_SECONDS` keeps timeout tests bounded. Runs are sequential within the test file so port reuse does not race, and each test owns its temp fixture. If ports or cleanup prove flaky in CI, stop and adjust the fixture design rather than weakening assertions.
- **Workflow guard strictness:** `scripts/lib/workflow-boundaries.test.ts` asserts exact env, needs, conditions, and step sequences. Changes must update the guard in the same commit rather than loosen it.
- **Main deploy coupling:** `Deploy Web` now requires `build-and-smoke`; if the smoke job is unexpectedly slow, web deploys wait for it. Ingest and infra deploy conditions stay independent.
- **Stop point:** if `pnpm lint`, `pnpm typecheck`, `pnpm test`, local build/smoke, fixture smoke tests, or the runtime PR gate check fail for reasons that require changing production code or secrets, stop and escalate rather than masking the check.

## Open questions

None. Catalog drift stays scheduled-only per the approved #631 decision, and branch protection stays on `Success`.
