---
title: Make PR CI secret-free for forks and move trusted checks off PR triggers (review 1)
status: superseded
date: 2026-12-31
Supersedes: docs/specs/2026-12-31-fork-safe-pr-ci.md
---

# Make PR CI secret-free for forks and move trusted checks off PR triggers (review 1)

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/631
- Plan: `docs/plans/2026-12-31-fork-safe-pr-ci.md` (status active; approved by Chris on 2026-12-31)
- Review finding report: `docs/reports/review-change-631-round-1.report.json` (partial/revise, confidence 91)
- Findings addressed: F1 medium/fix deploy condition assertions not per-job; F2 medium/fix Success gate failure behavior not asserted; F3 medium/fix trigger checks hardcode three files and use fragile raw regexes.
- Routing: findings are test-only regression-guard gaps within approved workflow behavior; no new human approval required under review-fix revision rules. Workflow YAML, docs, and behavior are unchanged.
- Active prior spec: `docs/specs/2026-12-31-fork-safe-pr-ci.md` (status active; becomes superseded after this revision passes its challenge).
- Glossary and ADRs: None new. No release contract content changes.

## Change summary

Preserve all approved workflow files, docs edits, and implementation behavior from the base spec exactly as committed at `603619d0`. Only `scripts/lib/workflow-boundaries.test.ts` changes and its spec test requirements.

Replace raw-string/regex workflow assertions with a dependency-free YAML-subset structural extractor in the test file (no new package or dependency, honoring the plan's no-new-dependency decision). It parses all `.github/workflows/*.yml` files into structured maps/lists/scalars sufficient for this repo's workflow syntax:

- Preprocess lines by stripping `#` comments outside single/double quotes while preserving indentation; skip blank lines. Exception: block-scalar bodies (`|`/`>`) are collected verbatim without comment stripping, so shell comments such as `# Deploy jobs are optional ...` in `main.yml` survive in the parsed run string.
- Scalar typing: single/double quoted scalars always become strings with quotes removed; unquoted `true`/`false` become booleans; unquoted `null`/`~` become null; unquoted integer/float tokens become numbers; all other unquoted scalars remain strings; block scalars remain strings with lines joined by `\n`. Inline flow lists `[a, b]` and maps `{ key: value }` produce arrays/objects recursively.
- Parse indentation-based maps and sequences, quoted keys, inline flow values, and block scalars into nested objects/arrays.
- Provide `parseWorkflow(text)` returning the document mapping; `triggersOf(doc)` returning the normalized `on` trigger map (supports map, list, or scalar forms); job lookup under `doc.jobs`.
- Provide `normalizeShell(value)`: drop full-line shell comments (`/^\s*#/` lines) from block scalar string, replace backslash-newline continuations (`\\\n`) with a single space, collapse whitespace runs to single spaces, and trim. Use exact normalized equality for Success run scripts and `if`/`needs` values.

Test assertions become structural (exactly 5 top-level tests in the file):

1. Workflow boundary file and trigger set: `readdirSync(".github/workflows")` filtered by `.yml`/`.yaml` sorted equals exactly `["ci.yml","deploy-infra.yml","main.yml","release.yml","scheduled-checks.yml"]`. Parse each file; assert exact trigger-key sets: `ci.yml: ["pull_request"]`, `main.yml: ["push","workflow_dispatch"]`, `scheduled-checks.yml: ["schedule"]`, `release.yml: ["push"]`, `deploy-infra.yml: ["workflow_dispatch"]`. Assert no parsed trigger key in any workflow is `pull_request_target`; comments mentioning that word do not fail.
2. PR workflow (parsed `ci.yml`): exact trigger keys `["pull_request"]`, `pull_request.branches` normalized `["main"]`; `JSON.stringify(parsedDoc)` contains no `secrets.`, `FIRESTORE_SERVICE_ACCOUNT_KEY_B64`, or `GOOGLE_APPLICATION_CREDENTIALS`; exact `Object.keys(doc.jobs)` order equals `["typecheck","lint","unit-test","e2e-test","success"]`; e2e-test steps run commands include `--project=workshop`, `pnpm exec firebase setup:emulators:firestore`, `pnpm --filter @pokedojo/db test:integration`, `pnpm --filter web test:emulator`; lint steps include `pnpm ops scan-contexts`; unit-test steps include `pnpm --filter web test:coverage`; no serialized value includes `--project=content`, `Seed Firestore (dev)`, or `Set up Firestore credentials`; Success gate exact assertions from item 5.
3. Main workflow (parsed `main.yml`): exact trigger keys `["push","workflow_dispatch"]`; `push.branches` normalized `["main"]`; `workflow_dispatch.inputs.deploy_target.required === false`, `type === "choice"`, `options` deep-equals `["none","all","infra","web","ingest"]`; exact `Object.keys(doc.jobs)` order equals `["typecheck","lint","unit-test","e2e-test","detect-changes","deploy-infra","deploy-web","deploy-ingest","success"]`; e2e-test steps serialized content includes `--project=content`, `Seed Firestore (dev)`, and `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64`; deploy job `needs` and `if` fields match exact normalized strings in item 6; Success gate exact assertions in item 5.
4. Scheduled workflow (parsed `scheduled-checks.yml`): exact trigger keys `["schedule"]`; `schedule` is list with first item `cron === "17 9 * * *"`; top-level `permissions.contents === "read"`; exact `Object.keys(doc.jobs)` equals `["set-catalog-check"]`; steps include `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64` and `pnpm ops set-catalog --check`.
5. Success gates and deploy gating exact predicates (parsed per job):
   - `ci.yml` success job: `name === "Success"`, `if` normalized `"always()"`, `needs` normalized `["typecheck","lint","unit-test","e2e-test"]`; first step `run` normalizedShell equals exactly `if [[ "${{ needs.typecheck.result }}" != "success" ]] || [[ "${{ needs.lint.result }}" != "success" ]] || [[ "${{ needs.unit-test.result }}" != "success" ]] || [[ "${{ needs.e2e-test.result }}" != "success" ]]; then echo "❌ Required checks failed" exit 1 fi echo "✅ All required checks passed"`.
   - `main.yml` success job: `name === "Success"`, `if` normalized `"always()"`, `needs` normalized `["typecheck","lint","unit-test","e2e-test","deploy-infra","deploy-web","deploy-ingest"]`; raw run string contains the shell comment `# Deploy jobs are optional`; normalizedShell of first step `run` equals exactly `if [[ "${{ needs.typecheck.result }}" != "success" ]] || [[ "${{ needs.lint.result }}" != "success" ]] || [[ "${{ needs.unit-test.result }}" != "success" ]] || [[ "${{ needs.e2e-test.result }}" != "success" ]]; then echo "❌ Required checks failed" exit 1 fi for job in deploy-infra deploy-web deploy-ingest; do result="${{ needs[job].result }}" 2>/dev/null || result="skipped" done if [[ "${{ needs.deploy-infra.result }}" == "failure" ]] || [[ "${{ needs.deploy-web.result }}" == "failure" ]] || [[ "${{ needs.deploy-ingest.result }}" == "failure" ]]; then echo "❌ Deploy job failed" exit 1 fi echo "✅ All required checks passed"`. The dead loop is intentionally preserved from baseline; exact equality pins comment placement/connectors/exit commands.
   - Deploy gating in `main.yml`: exact normalized `needs`/`if`:
     - `deploy-infra` needs `["typecheck","lint","unit-test","detect-changes"]`; if `needs.detect-changes.outputs.infra == 'true' || github.event.inputs.deploy_target == 'infra' || github.event.inputs.deploy_target == 'all'`.
     - `deploy-web` needs `["typecheck","lint","unit-test","e2e-test","detect-changes","deploy-infra"]`; if `always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success' && needs.e2e-test.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.web == 'true' || github.event.inputs.deploy_target == 'web' || github.event.inputs.deploy_target == 'all')`.
     - `deploy-ingest` needs `["typecheck","lint","unit-test","detect-changes","deploy-infra"]`; if `always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.ingest == 'true' || github.event.inputs.deploy_target == 'ingest' || github.event.inputs.deploy_target == 'all')`.

## Code touchpoints

- `scripts/lib/workflow-boundaries.test.ts`: replace string/regex helpers with the dependency-free parser and structural assertions described above; keep `node:fs`/`node:path` imports and Vitest style. Remove raw whole-file `secrets.` checks in favor of serialized parsed document checks; ensure comment mentions do not trigger findings while parsed `on` maps drive trigger assertions. Use `readdirSync` from `node:fs` to enumerate all workflow files sorted.
- No production/workflow/doc files change. `.github/workflows/ci.yml`, `main.yml`, `scheduled-checks.yml`, docs files, and ticket closure steps remain at reviewed behavior from base spec.

## Data and interface shapes

- Test-local parser returns nested `string | boolean | number | null | Array | Record<string, ...>` values; helper accessors normalize job `needs` (accept YAML list or flow list) and `if`/`run` block scalars (collapse whitespace).
- No production interface changes.

## Test cases

1. Exact sorted workflow filename set `["ci.yml","deploy-infra.yml","main.yml","release.yml","scheduled-checks.yml"]` and exact parsed trigger map for all five; no parsed trigger is `pull_request_target`; comments mentioning `pull_request_target` do not fail.
2. PR workflow exact trigger/branch/job order, secret-free serialized document, step command assertions, and no content/firestore credential steps; quoted `push` in `ci.yml`, quoted `pull_request` in `main.yml`/`scheduled-checks.yml`, trailing-comment trigger keys, and flow-style `pull_request: { branches: [main] }` are handled structurally (quoted additions fail allowed trigger sets; equivalent valid formatting passes).
3. Main workflow exact trigger/branch/dispatch `required === false`/type/options and job order plus content E2E/secret step structural assertions.
4. Scheduled workflow schedule-only cron/permissions/job/secret assertions.
5. Exact Success gates (if/needs/normalizedShell scripts including connectors, exit codes, main shell comment and baseline dead loop) and exact deploy needs/if per deploy job; mutations removing `always()`, flipping `||` to `&&`, changing `exit 1` to `exit 0`, removing deploy-infra guard from either deploy-web or deploy-ingest, or appending an extra clause all fail; adding a `.yml` or `.yaml` workflow file fails filename set.

Targeted test count is exactly 5 top-level tests.

## Verification commands

Run from ticket worktree `ci/631-fork-safe-pr-ci`:

- `pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts` -> exactly 5 tests pass.
- `ruby -ryaml -e 'ARGV.each { |f| YAML.load_file(f) }' .github/workflows/*.yml` -> exit 0.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` -> all pass.
- Mutation checks outside worktree (temp copy): removing deploy-web deploy-infra guard/always/extra clause fails; removing ci/main Success always or flip `||` to `&&` or `exit 1` to `exit 0` fails; adding pull_request_target to release.yml fails; adding a new `.yml` or `.yaml` workflow fails filename set; quoted push/pull_request additions fail; flow-style/trailing-comment valid formatting passes; comment mention of pull_request_target passes.
- `git diff --name-only 603619d0..HEAD` implementation delta -> only `scripts/lib/workflow-boundaries.test.ts` (plus plan/spec/report docs commits).

## Docs and generated updates

None beyond spec/review report records. No workflow/doc behavior change.

## Rollback and stop points

- Rollback: revert the test-only implementation commit and spec revision; workflows/docs remain at reviewed behavior.
- Stop if structural parser requires a new dependency or cannot catch the accepted mutation cases; escalate to planning for dependency decision rather than silently adding YAML package. Stop if any workflow behavior change is needed; route to review/plan.

## Open gaps

None.
