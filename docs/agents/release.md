# Release contract

How PokeDojo changes reach running environments, how to roll them back, and
what to watch afterward. Written 2026-12-22 from the actual GitHub Actions
workflows (`.github/workflows/ci.yml`, `main.yml`, `scheduled-checks.yml`, `release.yml`, `deploy-infra.yml`);
updated 2026-12-31 with release protection and safe tagging.

## How this repo releases

There are three paths. A merge to `main` deploys services; a `v*` tag cuts the
production web release.

| Change | Path | Workflow | Target |
|---|---|---|---|
| Any merged PR | Push to `main` | Main CI (`main.yml`) with change detection | `pokedojo-web-dev`, `pokedojo-ingest`, Pulumi infra when touched |
| Production web | Push `vX.Y.Z` tag on a `main` commit | Release (Production) (`release.yml`) with `production` environment approval | `pokedojo-web-prod` |
| Infrastructure | Manual dispatch from `main` | Deploy Infrastructure (Manual) (`deploy-infra.yml`) | Pulumi stack `dev` in `infra/` |

- PR CI (`ci.yml`) runs typecheck, lint, unit tests, emulator E2E, and the
  production web build plus built-server smoke check; `Success` remains the
  required branch-protection check. Main CI (`main.yml`) runs the same checks
  including real-dev content E2E and the web build/smoke, then change-detected
  deploy jobs: `Deploy Web` (`pokedojo-web-dev`), `Deploy Ingest`
  (`pokedojo-ingest`), `Deploy Infra` (`pulumi up --stack dev`). `Deploy Web`
  depends on the build/smoke job; deploy jobs and manual deploy dispatch only
  run on `refs/heads/main`. Manual dispatch with `deploy_target=none` runs the
  non-deploy checks without any deploy job; explicit deploy targets and push
  change detection keep their existing selection behavior.
- Catalog drift (`set-catalog-check`) requires Firestore credentials and runs
  only in the daily `scheduled-checks.yml` workflow, not PR CI or the `Success`
  branch-protection requirement.
- The Release workflow runs typecheck, lint, and unit tests on the tag, then
  waits for `production` environment approval before WIF authentication. A
  pre-auth guard requires the tag to be valid `vX.Y.Z` and its commit to be an
  ancestor of freshly fetched `origin/main`. It builds the web image tagged
  with the tag name and updates `pokedojo-web-prod`. It does not deploy ingest
  or infra.
- Release notes are manual after the tag exists. Run `pnpm ops release-notes draft <tag>`
  locally (requires local Vertex ADC and Firestore access), review with
  `pnpm ops release-notes show <tag>`, and publish with
  `pnpm ops release-notes publish <tag>` when the draft contains player-facing
  changes. If the draft command reports no user-facing changes, no draft is
  written and nothing is published. Publishing writes the `release_notes`
  Firestore document; the Release workflow does not generate notes
  automatically.
- Tags are lightweight semver tags on `main` commits, cut by a human: patch
  bumps for fixes, minor bumps for feature sets. Example: `v0.19.3` on
  `a7e41f01`. Never retag or move a pushed tag; cut a new one instead. The
  `v*` tag ruleset allows creation, update, and deletion only through the
  repository admin role bypass.
- WIF is restricted to repository `cdierkens/pokedojo` with `push` on
  `refs/heads/main`, `push` of a `refs/tags/v*` tag with
  `environment == "production"`, or `workflow_dispatch` from
  `refs/heads/main`. PR refs, non-main branches, non-`v` tags, and legacy tag
  workflows without the production environment claim fail WIF auth.

## Commands

- Merge: `gh pr merge <number> --repo cdierkens/pokedojo --squash` after checks pass.
- Production web release: `pnpm release patch` (or `minor|major|vX.Y.Z`) from a clean `main` that equals freshly fetched `origin/main`. The script rejects dirty, stale, or non-main checkouts and existing local or remote tags, and the release guard rejects malformed `vX.Y.Z` tags and commits not on `origin/main` before WIF auth.
- Explicit fallback: `git tag vX.Y.Z <main-sha> && git push origin vX.Y.Z` only after confirming clean `main` equals `origin/main` and `<main-sha>` is that commit; the push triggers the same `production` environment approval.
- Release notes: `pnpm ops release-notes draft vX.Y.Z`, then `show vX.Y.Z`, then
  `publish vX.Y.Z` only if the draft is non-empty and player-facing.
- Infra: `gh workflow run deploy-infra.yml --repo cdierkens/pokedojo --ref main`.
- Inspect: `gh pr checks <number>`, `gh run list --branch main`, `gh run watch <run-id>`, `gh run list --workflow=release.yml --limit=1`.

## Release protection settings and recovery

The settings are applied with the GitHub API. Inspect them before a release:

```bash
gh api /repos/cdierkens/pokedojo/rulesets
gh api /repos/cdierkens/pokedojo/environments/production
gh api /repos/cdierkens/pokedojo/environments/production/deployment-branch-policies
```

The ruleset targets `refs/tags/v*` with active `creation`, `update`, and
`deletion` rules. Outside the freeze its bypass actor is only `RepositoryRole`
`actor_id: 5` (repository admin). During the freeze its `bypass_actors` is empty
(so `current_user_can_bypass` is `never` and no one can push `v*` tags) and the
`.github/workflows/release.yml` workflow is disabled (`disabled_manually`) so
existing pre-patch Release runs cannot be re-run. The `production` environment
requires reviewer `cdierkens` (user id `4812409`), has
`can_admins_bypass: false` and `prevent_self_review: false`, and has a custom
deployment tag policy with name `v*` and type `tag`, with protected branches
disabled.

Freeze and bypass transition commands:

```bash
# Enforce freeze: clear bypass actors and verify
gh api -X PUT /repos/cdierkens/pokedojo/rulesets/30985572 --input - <<'EOF'
{"name":"Release tag protection","target":"tag","enforcement":"active","conditions":{"ref_name":{"include":["refs/tags/v*"],"exclude":[]}},"rules":[{"type":"creation"},{"type":"update"},{"type":"deletion"}],"bypass_actors":[]}
EOF
gh api /repos/cdierkens/pokedojo/rulesets/30985572 --jq '{bypass_actors,current_user_can_bypass}'

# Block reruns of pre-patch Release runs (disabling does not cancel existing runs, but blocks reruns)
gh workflow disable release.yml --repo cdierkens/pokedojo
gh workflow list --repo cdierkens/pokedojo --all | grep 'Release (Production)'

# Restore admin bypass only for the documented throwaway-tag test window / freeze lift
gh api -X PUT /repos/cdierkens/pokedojo/rulesets/30985572 --input - <<'EOF'
{"name":"Release tag protection","target":"tag","enforcement":"active","conditions":{"ref_name":{"include":["refs/tags/v*"],"exclude":[]}},"rules":[{"type":"creation"},{"type":"update"},{"type":"deletion"}],"bypass_actors":[{"actor_id":5,"actor_type":"RepositoryRole","bypass_mode":"always"}]}
EOF
gh api /repos/cdierkens/pokedojo/rulesets/30985572 --jq '{bypass_actors,current_user_can_bypass}'

# Re-enable Release workflow only after restricted WIF positive/negative checks pass
gh workflow enable release.yml --repo cdierkens/pokedojo
```

- Pause a broken ruleset: `gh api -X PUT /repos/cdierkens/pokedojo/rulesets/<id> -F enforcement=disabled`.
- Remove a broken ruleset: `gh api -X DELETE /repos/cdierkens/pokedojo/rulesets/<id>`.
- Update the production environment reviewer and tag policy:

```bash
gh api -X PUT /repos/cdierkens/pokedojo/environments/production --input - <<'EOF'
{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true},"reviewers":[{"type":"User","id":4812409}],"can_admins_bypass":false,"prevent_self_review":false}
EOF
```

- Re-add the custom tag policy if missing:
  `gh api -X POST /repos/cdierkens/pokedojo/environments/production/deployment-branch-policies -f name='v*' -f type=tag`.

**Release freeze:** from the moment the tag ruleset is active until the
restricted WIF condition is live and its positive `workflow_dispatch`-from-`main`
dev deploy and negative branch/tag WIF tests pass, do not push any `v*` tag and
do not re-run any pre-patch Release workflow. Enforce both technical controls:
ruleset `bypass_actors: []` with `current_user_can_bypass: never`, and
`release.yml` workflow disabled (`disabled_manually`) so existing pre-patch runs
cannot be re-run. While the old `main` Release workflow is in place it triggers
on any `v*` tag and has no `production` environment gate, so non-`vX.Y.Z` tags
are also blocked.

Required negative-test order after the restricted WIF condition is applied: first run positive
`workflow_dispatch` checks and the branch-only negative throwaway workflow (no
`v*` tag) while bypass is empty and `release.yml` is disabled. Then restore the
`RepositoryRole` 5 admin bypass with the command above, verify it, confirm the
throwaway commit has `.github/workflows/release.yml` removed and no Release run
exists, push the temporary non-release `v*` test tag to that throwaway commit,
and confirm only the throwaway workflow triggers, fails at auth with
provider-condition denial, and no `release.yml` run starts or waits for a
production environment. Delete the tag and branch immediately after. If any
production Release run triggers or auth succeeds, stop, clear bypass and
disable the workflow again, revert WIF, and reinstate the freeze. After the tag
test passes and the freeze is lifted, re-enable the Release workflow; keep the
admin bypass restored for the approval-gated production release. The `v0.22.1` tag on `f9f1b775`
(2026-12-31T16:37Z) breached this freeze before the ruleset admin bypass was
cleared; do not push any further `v*` tags and re-check
`gh run list --workflow=release.yml` before applying the restricted WIF condition.

**Break-glass WIF recovery:** if the restricted WIF condition denies `main` CI,
do not use gcloud IAM mutations. Reinstate the release freeze first: clear
ruleset `bypass_actors` with the command above, verify
`current_user_can_bypass: never`, disable `release.yml` with
`gh workflow disable release.yml --repo cdierkens/pokedojo`, and check
`gh run list --workflow=release.yml` shows no new Release run after recovery
starts. Merge a revert of the WIF provider change to `main` (a PR merge itself
does not require WIF), then from a clean `main` checkout in a `doctor.sh`-passing
operator shell with the pokedojo profile run `cd infra && pulumi login
gs://pokedojo-pulumi-state-pokemon-496719 && pulumi up --yes --stack dev` using
operator credentials. Keep the freeze and both controls until an
environment-claim-aware WIF condition is applied, its boundary tests pass, and
normal `main` CI auth is green. Record the recovery run.

**Rollback coupling:** if the WIF provider condition is reverted, reinstate the
freeze immediately and block all `v*` tags and legacy release reruns until an
environment-claim-aware condition is restored and its negative test passes.
After WIF is restricted, do not revert the release workflow alone: restoring a
workflow without `environment: production` breaks tag deploys while WIF requires
that claim. Revert it only together with the WIF rollback and freeze, or after
restoring the environment gate.

## Feature flags and rollout

`apps/web/app/lib/feature-flags.server.ts` defines the flags (`academy`,
`card-search`, `deck-radar`, `dojo`, `tracker-sync`) through OpenFeature with an
in-memory provider whose defaults live in code. `POKEDOJO_ENV` is authoritative:
`dev` enables every flag, while `prod` and `production` disable the request-host
fallback so `localhost` and `dev.` hostnames cannot enable flags in production.
`NODE_ENV=development` and `NODE_ENV=production` apply only when `POKEDOJO_ENV`
is unset. Request hostnames (`localhost`, `dev.*`) enable flags only in that
unset-environment local fallback.

There is no runtime flag service, so changing a flag default is a code change
and a deploy. A deploy replaces the Cloud Run image and sends traffic to the new
revision, so rollout is all-at-once unless a flag default is changed in a
separate PR before the release. Rollback is the previous revision or image.

## Rollback path

- Code: revert the merge commit on `main`; CI redeploys the affected services.
- Production web: update `pokedojo-web-prod` back to the previous image tag with an operator `gcloud run services update --project pokemon-496719 --region us-central1 --image us-central1-docker.pkg.dev/pokemon-496719/pokedojo/web:<prior-tag>`, or cut a forward-fix release from `main` with `pnpm release`. Do not re-run an old tag's Release workflow: legacy tag workflows lack the required `production` environment claim and WIF will reject them.
- Ingest: update `pokedojo-ingest` back to the previous commit-SHA image tag, or revert and let CI redeploy.
- Infra: revert the infra commit through a normal `main` merge and let CI apply it; do not run `pulumi up` from a feature branch.
- Data: there is no automatic data rollback; migrations and writes must be reversible by design or restored from backup. A published `release_notes` document is a manual Firestore write and has no automatic unpublish command; correct an exceptional bad entry by manual Firestore edit while retaining the tag history.

## Observability and health signals

- GitHub Actions run result for the merge or release.
- Cloud Run revision status and logs for `pokedojo-web-prod`, `pokedojo-web-dev`, and `pokedojo-ingest`.
- Ingest run records in Firestore and `pnpm ops status` for source health.
- Newsletter: `/transform/newsletter` logs and the draft edition in `newsletter_editions`.
- Web analytics events in Umami for user-facing changes.

## Post-release checks and success signals

1. The deploy run is green and the Cloud Run revision is serving.
2. Load the site; for newsletter changes check `/newsletter` and `/sitemap.xml`.
3. Release notes: run `draft`, `show`, and either `publish` when player-facing
   notes exist or confirm the no-draft output, then verify `/release-notes`
   lists the published entry when published and `/sitemap.xml` includes
   `/release-notes`.
4. For ingest changes, confirm the next scheduled source run succeeds and no watermark regresses.
5. For newsletter changes, confirm the next edition generates with the expected source mix.

## Follow-up window

- Web production releases: 24 hours after the tag deploy.
- Ingest and infra changes: until the next scheduled source run and the next weekly newsletter edition (up to 7 days).
- Follow-up starts when the deploy run succeeds. Close the ticket after the follow-up checks pass, and open a linked ticket for anything that does not.
