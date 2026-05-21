#!/usr/bin/env bash
set -euo pipefail

EMULATOR_PORT=8080
EMULATOR_PID=""

cleanup() {
  if [ -n "$EMULATOR_PID" ] && kill -0 "$EMULATOR_PID" 2>/dev/null; then
    echo "Stopping Firestore emulator (PID: $EMULATOR_PID)..."
    kill "$EMULATOR_PID" 2>/dev/null || true
    wait "$EMULATOR_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

echo "=== Starting Firestore Emulator ==="
FIRESTORE_EMULATOR_HOST=127.0.0.1:$EMULATOR_PORT \
GOOGLE_CLOUD_PROJECT=test-project \
pnpm exec firebase emulators:start --only firestore --project test-project > /tmp/firestore-emulator.log 2>&1 &
EMULATOR_PID=$!

echo "Waiting for emulator on port $EMULATOR_PORT..."
timeout 60 bash -c "while ! curl -sf http://127.0.0.1:$EMULATOR_PORT; do sleep 1; done"
echo "Emulator ready."

echo ""
echo "=== Seeding Firestore ==="
FIRESTORE_EMULATOR_HOST=127.0.0.1:$EMULATOR_PORT \
GOOGLE_CLOUD_PROJECT=test-project \
pnpm --filter @pokedojo/ingest exec tsx src/seed.ts

echo ""
echo "=== Running E2E Tests ==="
cd apps/web
FIRESTORE_EMULATOR_HOST=127.0.0.1:$EMULATOR_PORT \
GOOGLE_CLOUD_PROJECT=test-project \
pnpm exec playwright test "$@"
TEST_EXIT=$?
cd ..

exit $TEST_EXIT
