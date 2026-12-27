# Release contract

How PokeDojo changes reach running environments, how to roll them back, and
what to watch afterward. Written 2026-12-22 from the actual GitHub Actions
workflows (`.github/workflows/ci.yml`, `release.yml`, `deploy-infra.yml`,
`set-catalog-drift.yml`).

## How this repo releases

There are three paths. A merge to `main` deploys services; a `vX.Y.Z` tag cuts the
production web release (the workflow triggers on `v*`, but Verify Tag rejects
any tag that is not `vX.Y.Z`).

| Change | Path | Workflow | Target |
|---|---|---|---|
| Any merged PR | Push to `main` | CI (`ci.yml`) with change detection | `pokedojo-web-dev`, `pokedojo-ingest`, Pulumi infra when touched |
| Production web | Push a `vX.Y.Z` tag on a `main` commit | Release Trigger (`release-trigger.yml`) then main-defined Release (Production) (`release.yml`) | `pokedojo-web-prod` |
| Infrastructure | Manual dispatch | Deploy Infrastructure (Manual) (`deploy-infra.yml`) | Pulumi stack `dev` in `infra/` |

- CI on `main` runs typecheck, lint, unit tests, E2E, then change-detected
  deploy jobs: `Deploy Web` (`pokedojo-web-dev`), `Deploy Ingest`
  (`pokedojo-ingest`), `Deploy Infra` (`pulumi up --stack dev`). Deploy jobs
  only run on `main` pushes or a forced `deploy_target` dispatch.
- A tag push triggers the minimal `Release Trigger` workflow with no
  permissions, which hands off via `workflow_run` to the Release workflow
  defined on the default branch. `Verify Tag` runs the main branch's own
  scripts and fails unless exactly one `vX.Y.Z` tag points at the triggered
  commit, that commit is an ancestor of `origin/main`, the required `Success`
  check for its latest CI run concluded success, and no CI run for it is still
  in progress. Only then does `deploy-web` check out that verified commit,
  build the web image tagged with the tag name, and update `pokedojo-web-prod`.
  It does not deploy ingest or infra. The deploy job targets the `production`
  environment; tag rulesets and environment protection are configured in repo
  settings.
- Real-dev-Firestore content E2E runs on `main` pushes in `e2e-content.yml`;
  PR-triggered E2E is emulator-only and receives no Firestore secret.
- `pnpm release` refuses unless you are on `main` with a clean tree at
  `origin/main`, then waits for the `Success` check on that commit before
  tagging. Cut tags by hand only from a `main` commit whose `Success` check
  passed, for example to re-run a previous release for rollback. Tags are
  lightweight semver-ish tags on `main` commits, cut by a human: patch bumps
  for fixes, minor bumps for feature sets. Example: `v0.19.3` on `a7e41f01`.
  Never retag or move a pushed tag; cut a new one instead.
- Set Catalog Drift (`set-catalog-drift.yml`) runs daily at 09:17 UTC and on
  pushes to `main` that touch catalog or upstream ingest/db/logic/scripts
  paths. It has no manual dispatch or pull request trigger. It reports drift
  and does not deploy or gate merges.

## Commands

Prerequisites: `gh` and `jq` on PATH for `pnpm release`.

- Merge: `gh pr merge <number> --repo cdierkens/pokedojo --squash` after checks pass.
- Production web release: `pnpm release patch` (or `minor`/`major`) from a clean
  `main` at `origin/main`. It waits for the `Success` check, re-checks that
  `origin/main` has not moved, then tags and pushes.
- Manual rollback or historical release: `git tag vX.Y.Z <main-sha> && git push origin vX.Y.Z`
  only for a `main` commit whose `Success` check already passed, then re-run
  that tag's Release workflow if needed. Never tag while CI is still running.
- Infra: `gh workflow run deploy-infra.yml --repo cdierkens/pokedojo`.
- Inspect: `gh pr checks <number>`, `gh run list --branch main`, `gh run watch <run-id>`.

## Feature flags and rollout

`apps/web/app/lib/feature-flags.server.ts` defines the flags (`academy`,
`card-search`, `deck-radar`, `dojo`, `tracker-sync`) through OpenFeature with an
in-memory provider whose defaults live in code. Dev contexts (localhost, `dev.`
hostnames, `POKEDOJO_ENV=dev`, `NODE_ENV=development`) see every flag enabled.

There is no runtime flag service, so changing a flag default is a code change
and a deploy. A deploy replaces the Cloud Run image and sends traffic to the new
revision, so rollout is all-at-once unless a flag default is changed in a
separate PR before the release. Rollback is the previous revision or image.

## Rollback path

- Code: revert the merge commit on `main`; CI redeploys the affected services.
- Production web: re-run the previous tag's Release workflow, or update
  `pokedojo-web-prod` back to the previous image tag with `gcloud run services update`.
- Ingest: update `pokedojo-ingest` back to the previous commit-SHA image tag, or revert and let CI redeploy.
- Infra: revert the infra commit and run the manual Pulumi workflow.
- Data: there is no automatic data rollback; migrations and writes must be reversible by design or restored from backup.

## Observability and health signals

- GitHub Actions run result for the merge or release.
- Cloud Run revision status and logs for `pokedojo-web-prod`, `pokedojo-web-dev`, and `pokedojo-ingest`.
- Ingest run records in Firestore and `pnpm ops status` for source health.
- Newsletter: `/transform/newsletter` logs and the draft edition in `newsletter_editions`.
- Web analytics events in Umami for user-facing changes.

## Post-release checks and success signals

1. The deploy run is green and the Cloud Run revision is serving.
2. Load the site; for newsletter changes check `/newsletter` and `/sitemap.xml`.
3. For ingest changes, confirm the next scheduled source run succeeds and no watermark regresses.
4. For newsletter changes, confirm the next edition generates with the expected source mix.

## Follow-up window

- Web production releases: 24 hours after the tag deploy.
- Ingest and infra changes: until the next scheduled source run and the next weekly newsletter edition (up to 7 days).
- Follow-up starts when the deploy run succeeds. Close the ticket after the follow-up checks pass, and open a linked ticket for anything that does not.
