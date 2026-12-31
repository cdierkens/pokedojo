# Release contract

How PokeDojo changes reach running environments, how to roll them back, and
what to watch afterward. Written 2026-12-22 from the actual GitHub Actions
workflows (`.github/workflows/ci.yml`, `release.yml`, `deploy-infra.yml`).

## How this repo releases

There are three paths. A merge to `main` deploys services; a `v*` tag cuts the
production web release.

| Change | Path | Workflow | Target |
|---|---|---|---|
| Any merged PR | Push to `main` | CI (`ci.yml`) with change detection | `pokedojo-web-dev`, `pokedojo-ingest`, Pulumi infra when touched |
| Production web | Push `v*` tag on a `main` commit | Release (Production) (`release.yml`) | `pokedojo-web-prod` |
| Infrastructure | Manual dispatch | Deploy Infrastructure (Manual) (`deploy-infra.yml`) | Pulumi stack `dev` in `infra/` |

- CI on `main` runs typecheck, lint, unit tests, E2E, then change-detected
  deploy jobs: `Deploy Web` (`pokedojo-web-dev`), `Deploy Ingest`
  (`pokedojo-ingest`), `Deploy Infra` (`pulumi up --stack dev`). Deploy jobs
  only run on `main` pushes or a forced `deploy_target` dispatch.
- The Release workflow runs typecheck, lint, and unit tests on the tag, then
  builds the web image tagged with the tag name and updates
  `pokedojo-web-prod`. It does not deploy ingest or infra.
- Release notes are manual after the tag exists. Run `pnpm ops release-notes draft <tag>`
  locally (requires local Vertex ADC and Firestore access), review with
  `pnpm ops release-notes show <tag>`, and publish with
  `pnpm ops release-notes publish <tag>` when the draft contains player-facing
  changes. If the draft command reports no user-facing changes, no draft is
  written and nothing is published. Publishing writes the `release_notes`
  Firestore document; the Release workflow does not generate notes
  automatically.
- Tags are lightweight semver-ish tags on `main` commits, cut by a human:
  patch bumps for fixes, minor bumps for feature sets. Example: `v0.19.3` on
  `a7e41f01`. Never retag or move a pushed tag; cut a new one instead.

## Commands

- Merge: `gh pr merge <number> --repo cdierkens/pokedojo --squash` after checks pass.
- Production web release: `git tag vX.Y.Z <main-sha> && git push origin vX.Y.Z`.
- Release notes: `pnpm ops release-notes draft vX.Y.Z`, then `show vX.Y.Z`, then
  `publish vX.Y.Z` only if the draft is non-empty and player-facing.
- Infra: `gh workflow run deploy-infra.yml --repo cdierkens/pokedojo`.
- Inspect: `gh pr checks <number>`, `gh run list --branch main`, `gh run watch <run-id>`.
- Roll back production web: re-run the previous tag's Release workflow
  (`gh run rerun <prior-release-run-id> --repo cdierkens/pokedojo`), or update
  the service image directly:
  `gcloud run services update pokedojo-web-prod --project pokemon-496719 --region us-central1 --image us-central1-docker.pkg.dev/pokemon-496719/pokedojo/web:<prior-tag>`.
  Local gcloud defaults to another project, so always pass
  `--project pokemon-496719 --region us-central1`.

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
- Production web: re-run the previous tag's Release workflow with
  `gh run rerun <prior-release-run-id> --repo cdierkens/pokedojo`, or update
  `pokedojo-web-prod` back to the previous image tag with
  `gcloud run services update pokedojo-web-prod --project pokemon-496719 --region us-central1 --image us-central1-docker.pkg.dev/pokemon-496719/pokedojo/web:<prior-tag>`.
- Ingest: update `pokedojo-ingest` back to the previous commit-SHA image tag, or revert and let CI redeploy.
- Infra: revert the infra commit and run the manual Pulumi workflow.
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
