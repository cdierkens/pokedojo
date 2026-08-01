#!/usr/bin/env bash
# Local E2E: firebase emulators (auth + firestore, rules loaded) + seeded
# data + Playwright. See .agents/skills/local-e2e.
set -euo pipefail

exec bash "$(dirname "$0")/with-firebase-emulators.sh" bash -c '
  set -euo pipefail
  echo "=== Seeding Firestore ==="
  pnpm --filter @pokedojo/ingest exec tsx src/seed.ts
  echo "=== Running E2E Tests ==="
  cd apps/web
  pnpm exec playwright test "$@"
' _ "$@"
