# Release Contract

This contract is the current source of truth for release commands in this repo.

- **Release action:** merge approved changes to `main`, then run `pnpm release [patch|minor|major|vX.Y.Z]` (`scripts/release.sh`), which computes the next tag, tags, and pushes it. The Release (Production) workflow runs typecheck, lint and unit tests, builds the web Docker image, pushes it to Artifact Registry as `pokedojo/web:<tag>`, and updates Cloud Run `pokedojo-web-prod`. Infrastructure deploys automatically from `main` through CI when `infra/**` changes (`ci.yml` `deploy-infra` job); the manual Deploy Infrastructure workflow is only for forced or repeat runs.
- **Environments:** production Cloud Run `pokedojo-web-prod` (and ingest services) in GCP project `pokemon-496719`, region `us-central1`, served at `https://pokedojo.pro`; dev services deploy from `main`. GitHub Actions authenticates with Workload Identity Federation.
- **Commands:**
  - PR checks (CI): `pnpm typecheck`, `pnpm lint`, `pnpm test -- --filter='!web'`, `pnpm --filter web test:coverage`, the set-catalog drift check and the E2E suite.
  - Merge the approved PR on GitHub.
  - Release: `pnpm release patch` (or `minor`, `major`, or an explicit `vX.Y.Z`), then watch the Release (Production) workflow.
  - Infrastructure: automatic on `main` when `infra/**` changes. `gh workflow run deploy-infra.yml` only for a forced or repeat deploy.
- **Feature flags and rollout:** the tag deploy is the rollout, but the web app has route flags (`dojo`, `deck-radar` in `apps/web/app/lib/feature-flags.server.ts`) that default off and return 404 when required. A release does not enable them. Record any flag a release depends on in the release record.
- **Rollback path:** find the previous release tag and redeploy its image:
  `gcloud run services update pokedojo-web-prod --image us-central1-docker.pkg.dev/pokemon-496719/pokedojo/web:vPREVIOUS --region us-central1 --project pokemon-496719`.
  Artifact Registry keeps `v`-tagged images. Then revert the bad commit on `main` and ship a new tag. An infrastructure revert merged to `main` is applied by CI automatically; do not also run the manual workflow for it.
- **Observability and health signals:** GitHub Actions Release run status, Cloud Run revision health in the console, `https://pokedojo.pro` response, and Umami traffic and error events.
- **Post-release checks and success signals:** the Release workflow is green; `curl -I https://pokedojo.pro` returns a healthy response; the changed route or link behaves as the ticket expects (and any required flag is on); the Cloud Run revision serves the new tag; no new errors in Cloud Run logs; Umami shows no drop in traffic. On rollback, repeat the checks against the restored revision.
- **Follow-up window:** immediate post-deploy check plus one business-day health check.
