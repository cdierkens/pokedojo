#!/usr/bin/env bash
# Local E2E: firebase emulators (auth + firestore, rules loaded) + seeded
# data + Playwright. See .agents/skills/local-e2e.
#
# Mirrors CI (ci.yml e2e-test job): --client-only points only the browser at
# the emulators, leaving server-side reads (glossary/articles/scenarios) on
# real dev Firestore via the ambient ADC from .envrc. The seed writes
# dev-scoped content idempotently.
set -euo pipefail

exec bash "$(dirname "$0")/with-firebase-emulators.sh" --client-only bash -c '
  set -euo pipefail
  echo "=== Seeding Firestore (dev) ==="
  POKEDOJO_ENV=dev pnpm --filter @pokedojo/ingest exec tsx src/seed.ts
  echo "=== Running E2E Tests ==="
  cd apps/web
  pnpm exec playwright test "$@"
' _ "$@"
