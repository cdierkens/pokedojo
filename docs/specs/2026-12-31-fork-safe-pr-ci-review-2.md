---
title: Make PR CI secret-free for forks and move trusted checks off PR triggers (review 2)
status: superseded
date: 2026-12-31
Supersedes: docs/specs/2026-12-31-fork-safe-pr-ci-review-1.md
---

# Make PR CI secret-free for forks and move trusted checks off PR triggers (review 2)

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/631
- Plan: `docs/plans/2026-12-31-fork-safe-pr-ci-review-1.md` (status active; approved by Chris on 2026-12-31 with "approved"; supersedes base plan)
- Review finding report: `docs/reports/review-change-631-round-2.report.json` (partial/revise, confidence 93)
- Findings addressed: F1 step/command assertions document-wide; F2 custom parser fail-open YAML handling; F3 secret-free assertion misses secret-context syntax; F4 Success gate can be disabled; F5 plan decision conflict resolved by plan amendment allowing direct yaml devDependency.
- Routing: test/tooling-only findings within approved plan amendment; no workflow behavior/scope change. No new human approval beyond approved plan amendment required under review-fix rules.
- Active prior spec: `docs/specs/2026-12-31-fork-safe-pr-ci-review-1.md` (becomes superseded after this revision passes its challenge).
- Glossary and ADRs: None new.

## Change summary

Preserve workflow YAML and docs exactly from implementation head `603619d0`; current reviewed head is `3149db5` (only test/spec/report docs differ from `603619d0`). Replace `scripts/lib/workflow-boundaries.test.ts`'s custom YAML subset parser with the `yaml` package strict parser and tighten assertions per review round 2 findings.

- `scripts/package.json`: add devDependency `"yaml": "^2.9.0"` under `@pokedojo/scripts`.
- `pnpm-lock.yaml`: update via `pnpm install` (not only `--lockfile-only`) so `yaml` links into `scripts/node_modules`; inspect diff to contain only the scripts importer yaml entry and no unrelated version churn.
- `scripts/lib/workflow-boundaries.test.ts`: use `parseAllDocuments` from `yaml`; helpers:

```ts
import { parseAllDocuments } from "yaml";
type YamlValue = boolean | null | number | string | YamlMap | YamlValue[];
interface YamlMap { [key: string]: YamlValue; }
```

Parser helper:
```ts
const parseWorkflow = (name: string): YamlMap => {
  const text = readFileSync(join(WORKFLOW_DIR, name), "utf8");
  const documents = parseAllDocuments(text, { strict: true, uniqueKeys: true });
  if (documents.length !== 1) throw new Error(`${name}: expected one YAML document`);
  const doc = documents[0];
  if (doc === undefined || doc.errors.length > 0) {
    throw new Error(`${name}: ${doc?.errors.map((error) => error.message).join("; ") ?? "missing document"}`);
  }
  const value: unknown = doc.toJS();
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${name}: expected top-level mapping`);
  }
  return asMap(value); // type-guard helper traverses object record without assertions
};
```
Strict parser errors/multi-doc/malformed YAML fail tests (fail closed). Helper functions: `asMap`, `listOf`, `triggersOf` (supports object/list/string; note YAML 1.2 parse keeps `on` as key string), `normalizeWhitespace`, `normalizeShell` (drop shell comment lines, replace `\\\n` with space, collapse whitespace), `jobMap(doc, id)`, `stepsOf(job)` returning map[], `stepByName(steps, name)`, `works` helpers:
- `assertNoSecrets(doc)`: recursively collect every parsed key and string value; fail if any matches `/\bsecrets\b/iu`, contains `FIRESTORE_SERVICE_ACCOUNT_KEY_B64`, or `GOOGLE_APPLICATION_CREDENTIALS` (catches `secrets.X`, `secrets['X']`, `toJSON(secrets)`, `secrets: inherit`, env keys).
- `assertStepRun(job, stepName, expectedRun)`: locate named step and assert `normalizeShell(step.run) === expectedRun` exactly. Never use substring `contains` for command assertions.
- `stepRuns(job)`: helper `assertUnnamedRuns(job, expectedRuns)` filters `stepsOf(job)` to steps with no `name` field AND a `run` field (skipping unnamed `uses` steps), maps to `normalizeShell(step.run)`, and deep-equals the full expected ordered array; separate `assertStepUses(job, stepIndexOrName, uses, with?)` asserts exact `uses`/`with` for action steps. Never include unnamed uses steps in unnamed run arrays.
- `assertStepOrder(job, earlierName, laterRun)`: find indices and assert earlier named step appears before the later step with normalized run value.
- `assertGateEnabled(job)`: assert job `if` normalized `always()`, no truthy `continue-on-error` on job (`job["continue-on-error"]` is undefined or false), and success check step has `name === "Check required jobs"`, no truthy `continue-on-error`, and `if` absent or normalized `always()`.

Five top-level tests remain, and each uses structural per-job/step assertions:

1. `enumerates all workflows with exact triggers and no pull_request_target`:
   - sorted workflow filenames equal exactly `["ci.yml","deploy-infra.yml","main.yml","release.yml","scheduled-checks.yml"]`;
   - exact parsed trigger-key sets from `triggersOf(parseWorkflow(file))`: ci `["pull_request"]`, deploy-infra `["workflow_dispatch"]`, main `["push","workflow_dispatch"]`, release `["push"]`, scheduled `["schedule"]`;
   - no parsed trigger key equals `pull_request_target`; comments are ignored by parser and do not fail.
2. `keeps the PR workflow secret-free and pull_request only`:
   - `name === "CI"`; trigger exact `["pull_request"]`; `pull_request.branches` `["main"]`; `assertNoSecrets(doc)`;
   - exact job keys order `["typecheck","lint","unit-test","e2e-test","success"]`;
   - typecheck steps: exact ordered unnamed run values `["pnpm install --frozen-lockfile","pnpm typecheck"]`; unnamed uses steps checkout, pnpm/action-setup, setup-node with node-version 24/cache pnpm;
   - lint steps: exact ordered unnamed run values `["pnpm install --frozen-lockfile","pnpm lint"]`; step named `Scan tracked files for browser context and credential material` has normalized run exactly `pnpm ops scan-contexts`; `assertStepOrder("lint","Scan tracked files for browser context and credential material","pnpm lint")`;
   - unit-test steps: exact ordered unnamed run values `["pnpm install --frozen-lockfile","pnpm test -- --filter='!web'"]`; step named `Web tests and route coverage` normalized run exactly `pnpm --filter web test:coverage`;
   - e2e-test steps exact named/unnamed sequence: unnamed run step array exactly `["pnpm install --frozen-lockfile"]`; unnamed uses steps checkout, pnpm/action-setup, setup-node with node-version 24/cache pnpm; step `Install Playwright browsers` normalized run exactly `pnpm --filter web exec playwright install chromium --with-deps`; step `Set up Java (required by Firebase emulators)` uses `actions/setup-java@v4` with `with.distribution === "temurin"` and `with["java-version"] === "21"`; step `Pre-download Firebase emulators` normalized run exactly `pnpm exec firebase setup:emulators:firestore`; step `Run Firestore decode-policy integration tests` normalized run exactly `bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db test:integration`; step `Run web emulator tests (auth session, rules)` normalized run exactly `bash scripts/with-firebase-emulators.sh pnpm --filter web test:emulator`; step `Run Playwright E2E tests (workshop, fully emulated)` normalized run exactly `bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop` with env `POKEDOJO_ENV: dev`; no step name/run includes `Set up Firestore credentials`, `Seed Firestore (dev)`, `--project=content`;
   - forbidden content checks scoped to parsed document values (no secret tokens) as above; commands must be in their exact job/step, not merely elsewhere in document.
3. `keeps trusted checks and content E2E in the main workflow`:
   - `name === "Main CI"`; triggers exact `["push","workflow_dispatch"]`; push.branches `["main"]`; dispatch inputs.deploy_target `required === false`, `type === "choice"`, options deep-equal `["none","all","infra","web","ingest"]`;
   - exact job keys order `["typecheck","lint","unit-test","e2e-test","detect-changes","deploy-infra","deploy-web","deploy-ingest","success"]`;
   - e2e-test steps specifically, exact normalized runs and env: step `Set up Firestore credentials` normalized run exactly `echo "$FIRESTORE_SERVICE_ACCOUNT_KEY_B64" | base64 -d > /tmp/firestore-key.json` and env.FIRESTORE_SERVICE_ACCOUNT_KEY_B64 === `${{ secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64 }}`; step `Seed Firestore (dev)` normalized run exactly `pnpm --filter ingest seed` with env `GOOGLE_APPLICATION_CREDENTIALS: "/tmp/firestore-key.json"`, `GOOGLE_CLOUD_PROJECT: "${{ vars.GOOGLE_CLOUD_PROJECT }}"`, `FIRESTORE_DATABASE_ID: "(default)"`, `POKEDOJO_ENV: "dev"`; step `Run Playwright E2E tests (content, real dev Firestore)` normalized run exactly `bash scripts/with-firebase-emulators.sh --client-only pnpm --filter web test:e2e --project=content` with same four env values; other e2e-test steps match baseline ci e2e steps exact runs/uses;
   - serialized steps of jobs other than e2e-test contain none of `--project=content`, `Seed Firestore (dev)`, `Set up Firestore credentials`, `/tmp/firestore-key.json`; e2e-test steps contain no maintain-named commands (`Deploy Infra`, `Deploy Web`, `Deploy Ingest`, `Detect Changes`); exact assertions below for deploy/success.
4. `keeps scheduled drift off PR and dispatch triggers`:
   - `name === "Scheduled Checks"`; trigger exact `["schedule"]`; `schedule` array first map `cron === "17 9 * * *"`; top-level permissions.contents === "read";
   - exact job keys `["set-catalog-check"]`; step named `Set up Firestore credentials` normalized run exactly `echo "$FIRESTORE_SERVICE_ACCOUNT_KEY_B64" | base64 -d > /tmp/firestore-key.json` and env.FIRESTORE_SERVICE_ACCOUNT_KEY_B64 === `${{ secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64 }}`; step named `Check committed set catalog against Firestore` normalized run exactly `pnpm ops set-catalog --check` with exact env `GOOGLE_APPLICATION_CREDENTIALS: "/tmp/firestore-key.json"`, `GOOGLE_CLOUD_PROJECT: "${{ vars.GOOGLE_CLOUD_PROJECT }}"`, `FIRESTORE_DATABASE_ID: "(default)"`; no other job keys or trigger keys.
5. `keeps Success gates and deploy conditions exact`:
   - ci success: `name === "Success"`, `assertGateEnabled(success)`, normalized `if === "always()"`, needs deep-equal `["typecheck","lint","unit-test","e2e-test"]`, `steps` length 1, step name `Check required jobs`, normalizedShell run exact `if [[ "${{ needs.typecheck.result }}" != "success" ]] || [[ "${{ needs.lint.result }}" != "success" ]] || [[ "${{ needs.unit-test.result }}" != "success" ]] || [[ "${{ needs.e2e-test.result }}" != "success" ]]; then echo "❌ Required checks failed" exit 1 fi echo "✅ All required checks passed"`.
   - main success: name Success, assertGateEnabled, if always(), needs deep-equal `["typecheck","lint","unit-test","e2e-test","deploy-infra","deploy-web","deploy-ingest"]`, steps length 1, step name Check required jobs, raw run string contains `# Deploy jobs are optional`, normalizedShell run exact `if [[ "${{ needs.typecheck.result }}" != "success" ]] || [[ "${{ needs.lint.result }}" != "success" ]] || [[ "${{ needs.unit-test.result }}" != "success" ]] || [[ "${{ needs.e2e-test.result }}" != "success" ]]; then echo "❌ Required checks failed" exit 1 fi for job in deploy-infra deploy-web deploy-ingest; do result="${{ needs[job].result }}" 2>/dev/null || result="skipped" done if [[ "${{ needs.deploy-infra.result }}" == "failure" ]] || [[ "${{ needs.deploy-web.result }}" == "failure" ]] || [[ "${{ needs.deploy-ingest.result }}" == "failure" ]]; then echo "❌ Deploy job failed" exit 1 fi echo "✅ All required checks passed"`.
   - deploy-infra needs exact list `["typecheck","lint","unit-test","detect-changes"]`; normalized if exact string `needs.detect-changes.outputs.infra == 'true' || github.event.inputs.deploy_target == 'infra' || github.event.inputs.deploy_target == 'all'`.
   - deploy-web needs exact list `["typecheck","lint","unit-test","e2e-test","detect-changes","deploy-infra"]`; normalized if exact string `always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success' && needs.e2e-test.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.web == 'true' || github.event.inputs.deploy_target == 'web' || github.event.inputs.deploy_target == 'all')`.
   - deploy-ingest needs exact list `["typecheck","lint","unit-test","detect-changes","deploy-infra"]`; normalized if exact string `always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.ingest == 'true' || github.event.inputs.deploy_target == 'ingest' || github.event.inputs.deploy_target == 'all')`.
   - Exact expected strings are copied from current `main.yml` baseline at `603619d0`; implementer must preserve them verbatim.

## Code touchpoints

- `scripts/package.json`: devDependencies add `"yaml": "^2.9.0"`.
- `pnpm-lock.yaml`: updated by `pnpm install`; only scripts importer adds yaml specifier; no version changes.
- `scripts/lib/workflow-boundaries.test.ts`: replace all custom parser code with `yaml` `parseAllDocuments`; implement helpers/tests above; exactly 5 top-level tests.
- No workflow/doc behavior files change (`git diff 603619d0..HEAD -- .github docs/agents .agents docs/INDEX.md` empty).

## Data and interface shapes

- `yaml.parseAllDocuments(text,{strict:true,uniqueKeys:true})` returns one Document; `.toJS()` yields mapping parsed with YAML 1.2 scalar types (`false` boolean; `on` string key; block scalars strings). Test helper rejects errors/multiple docs/non-map.
- Test helpers traverse parsed keys/values without type assertions to find secret tokens; scoped job/step lookups return maps; normalized conditions/scripts collapse whitespace as before.

## Test cases

1. Filename/trigger enumeration and no pull_request_target (comments ignored; multiline flow/quoted/escaped/quoted keys handled by yaml parser).
2. PR workflow exact triggers, secret-free token check (including `secrets.X`, `secrets['X']`, `toJSON(secrets)`, `secrets: inherit`), exact job order, per-job step run assertions, forbidden content absent.
3. Main workflow exact triggers/dispatch options/job order, per-e2e-step credential/seed/content E2E assertions, content/secret strings absent from other jobs.
4. Scheduled workflow exact schedule/permissions/job/step run and secret env assertions.
5. Exact Success gates (job/step disable guards `continue-on-error`/`if`, exact normalized scripts including connectors/exit 1/comment/dead loop) and exact deploy needs/if per deploy job, with inline exact strings above.

Mutation matrix required in temp copy: every previous round-1 F1-F3 mutation plus round-2 F1-F4 mutations:
- fail: moving workshop E2E/coverage/scan-contexts to another job; moving main credentials/seed/content E2E to deploy-ingest or success; echo replacements (`echo skipped`, `echo --project=content`, echo-only credential command, scheduled `run: echo skipped` while step name unchanged, echo replacements for scan-contexts/coverage/workshop commands); multi-line flow map hiding `pull_request_target` in release.yml; extra spaces after list dash hiding secret in ci.yml; escaped quote before `#` truncating secret scalar in ci.yml; plain scalar continuation hiding secret; adding `${{ secrets.X }}`, `${{ secrets['X'] }}`, `${{ toJSON(secrets) }}`, `${{ (secrets).KEY }}`, `${{ ( toJSON(secrets) ) }}` to ci.yml; adding `if: false` or `continue-on-error: true` to Success job or check step in both ci.yml and main.yml; extra `.yml`/`.yaml` workflow; removing deploy-infra guard/always/extra clause; flipping || to &&; exit 1 to exit 0; quoted push/pull_request additions; malformed YAML, duplicate keys, multi-document workflow, and non-mapping top-level workflow root.
- pass: flow-style valid trigger, trailing comment, comment mentioning pull_request_target, valid multiline flow with allowed triggers, indentless sequence under `tags` in release.yml with same trigger key set, indentless trigger list under `on` in release.yml `on:\n- push` (trigger key set `["push"]` passes).
- fail: indentless trigger list with extra trigger `on:\n- push\n- pull_request_target` in release.yml (trigger set fails).

## Verification commands

Run from worktree `ci/631-fork-safe-pr-ci`:

- `pnpm install --frozen-lockfile` after updating manifest/lock -> verifies lockfile consistency and links yaml (`node -e "console.log(require.resolve('yaml'))"` from scripts if needed).
- `git diff 603619d0..HEAD -- .github docs/agents .agents docs/INDEX.md` -> empty.
- `git diff -- pnpm-lock.yaml` -> only scripts importer yaml entry.
- `pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts` -> exactly 5 tests pass.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` -> all pass.
- Temp-copy mutation matrix above all fail/pass as expected; malformed/duplicate-key/multi-doc workflow yaml causes test failure.

## Docs and generated updates

- Plan amendment `docs/plans/2026-12-31-fork-safe-pr-ci-review-1.md` active; base plan superseded; spec review-2 active; prior specs superseded; reports/records.
- No workflow/docs/product files change; no generated outputs except pnpm lockfile importer entry.

## Rollback and stop points

- Rollback: revert test/manifest/lock/docs commit; workflows remain unchanged; remove yaml devDependency/lock entry if reverting.
- Stop if pnpm install changes unrelated packages or adds runtime dependency; stop if yaml parser cannot be imported in scripts tests; stop if any workflow behavior/docs change needed.

## Open gaps

None.
