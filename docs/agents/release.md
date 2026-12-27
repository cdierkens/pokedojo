# Release contract

How PokeDojo changes reach running environments, how to roll them back, and
what to watch afterward. Written 2026-12-22 from the actual GitHub Actions
workflows (`.github/workflows/ci.yml`, `release-trigger.yml`, `release.yml`,
`deploy-infra.yml`, `e2e-content.yml`, `set-catalog-drift.yml`).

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
  only run on `main` pushes. `Success` also fails if `Detect Changes` fails.
- A tag push triggers the minimal `Release Trigger` workflow with no
  permissions, which hands off via `workflow_run` to the Release workflow
  defined on the default branch. `Verify Tag` runs the main branch's own
  scripts with full history and fails unless exactly one valid `vX.Y.Z` tag
  (annotated or lightweight) points at the triggered commit, that commit is an
  ancestor of `origin/main`, the required `Success` check for its latest CI
  run concluded success with no CI run in progress, and a successful
  `e2e-content` run exists for that commit. Only then does `deploy-web` check
  out that verified commit into `source/`, build it with the default branch's
  `build-web-image` action, and update `pokedojo-web-prod` with the tag name.
  It does not deploy ingest or infra. The deploy job targets the `production`
  environment.
- Real-dev-Firestore content E2E runs on every `main` push in
  `e2e-content.yml` and gates production release through `Verify Tag`; main
  dev deploys do not wait on it. PR-triggered E2E is emulator-only and receives
  no Firestore secret.
- `pnpm release` refuses unless you are on `main` with a clean tree at
  `origin/main`, computes the next version from the highest semver tag on
  `origin` reachable from HEAD, refuses commits that already carry a valid
  release tag, and waits for both the `Success` check and the latest
  `e2e-content` run on that commit before tagging. It then re-checks that
  neither `HEAD` nor `origin/main` moved. Tags are lightweight or annotated
  `vX.Y.Z` tags on `main` commits, cut by a human: patch bumps for fixes,
  minor bumps for feature sets. Never retag or move a pushed tag.
- Outstanding manual setup (not yet configured): a tag ruleset restricting
  `v*` tag creation/deletion, protection on the `production` environment with
  required reviewers and a tag policy, and an IAM review scoping WIF attribute
  conditions and the shared deploy service account. `deploy-infra.yml` and
  WIF-backed deploy jobs still rely on repo write access until those settings
  exist.
- Set Catalog Drift (`set-catalog-drift.yml`) runs daily at 09:17 UTC and on
  pushes to `main` that touch catalog or upstream ingest/db/logic/scripts
  paths. It has no manual dispatch or pull request trigger. It reports drift
  and does not deploy or gate merges.

## Commands

Prerequisites: `gh` and `jq` on PATH for `pnpm release`.

- Merge: `gh pr merge <number> --repo cdierkens/pokedojo --squash` after checks pass.
- Production web release: `pnpm release patch` (or `minor`/`major`) from a clean
  `main` at `origin/main`. It waits for the `Success` check and `e2e-content`
  run on that commit, re-checks that `origin/main` has not moved, then tags
  and pushes.
- Rollback: re-run the Release workflow for the previous tag, or update
  `pokedojo-web-prod` back to its previous image tag with
  `gcloud run services update`. Do not cut a new tag on a commit that already
  has a release tag; `Verify Tag` requires exactly one valid `vX.Y.Z` tag at
  the commit. Pre-migration `main` commits still carry the legacy tag-push
  workflow, so use the `gcloud` image rollback for those instead of pushing a
  tag.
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
