# Release Contract

This contract is the current source of truth for release commands in this repo.

- **Release action:** merge approved changes to `main`, then push a `v*` tag. The Release (Production) workflow runs typecheck, lint and unit tests, builds the web Docker image, pushes it to Artifact Registry as `pokedojo/web:<tag>`, and updates the Cloud Run service `pokedojo-web-prod`. Infrastructure changes deploy separately through the manual Deploy Infrastructure workflow (Pulumi), which must never change a running Cloud Run image.
- **Environments:** production Cloud Run `pokedojo-web-prod` (and ingest services) in GCP project `pokemon-496719`, region `us-central1`, served at `https://pokedojo.pro`; dev services deploy from `main`. GitHub Actions authenticates with Workload Identity Federation.
- **Commands:**
  - PR checks (CI): `pnpm typecheck`, `pnpm lint`, `pnpm test -- --filter='!web'`, `pnpm --filter web test:coverage`, the set-catalog drift check and the E2E suite.
  - Merge the approved PR on GitHub.
  - Release: `git tag vX.Y.Z && git push origin vX.Y.Z` (semantic version, next after the latest tag) and watch the Release (Production) workflow.
  - Infrastructure (only when infra changed): `gh workflow run deploy-infra.yml`.
- **Feature flags and rollout:** none. The tag deploy is the rollout.
- **Rollback path:** find the previous release tag and redeploy its image:
  `gcloud run services update pokedojo-web-prod --image us-central1-docker.pkg.dev/pokemon-496719/pokedojo/web:vPREVIOUS --region us-central1 --project pokemon-496719`.
  Artifact Registry keeps `v`-tagged images. Then revert the bad commit on `main` and ship a new tag. Infrastructure rollback is a Pulumi revert through the manual workflow.
- **Observability and health signals:** GitHub Actions Release run status, Cloud Run revision health in the console, `https://pokedojo.pro` response, and Umami traffic and error events.
- **Post-release checks and success signals:** the Release workflow is green; `curl -I https://pokedojo.pro` returns a healthy response; the changed route or link behaves as the ticket expects; the Cloud Run revision serves the new tag; no new errors in Cloud Run logs; Umami shows no drop in traffic. On rollback, repeat the checks against the restored revision.
- **Follow-up window:** immediate post-deploy check plus one business-day health check.
