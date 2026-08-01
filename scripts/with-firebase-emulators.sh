#!/usr/bin/env bash
# Starts the Firebase auth + firestore emulators (with firestore.rules
# loaded), exports emulator env, runs the given command, stops emulators.
#
# Usage: bash scripts/with-firebase-emulators.sh <command> [args...]
set -euo pipefail

EMULATOR_PID=""

cleanup() {
  if [ -n "$EMULATOR_PID" ] && kill -0 "$EMULATOR_PID" 2>/dev/null; then
    echo "Stopping Firebase emulators (PID: $EMULATOR_PID)..."
    kill "$EMULATOR_PID" 2>/dev/null || true
    wait "$EMULATOR_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

echo "=== Starting Firebase emulators (auth + firestore) ==="
pnpm exec firebase emulators:start --only auth,firestore --project demo-pokedojo \
  > /tmp/firebase-emulators.log 2>&1 &
EMULATOR_PID=$!

wait_for() {
  local url=$1 label=$2 tries=60
  echo "Waiting for $label..."
  until curl -sf "$url" > /dev/null; do
    tries=$((tries - 1))
    if [ "$tries" -le 0 ]; then
      echo "Timed out waiting for $label" >&2
      exit 1
    fi
    sleep 1
  done
}

wait_for http://127.0.0.1:8080 "firestore emulator on 8080"
wait_for http://127.0.0.1:9099 "auth emulator on 9099"
echo "Emulators ready."

export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
export GOOGLE_CLOUD_PROJECT=demo-pokedojo
export GCLOUD_PROJECT=demo-pokedojo
export VITE_FIREBASE_EMULATOR=1
export VITE_FIREBASE_API_KEY=demo-api-key
export VITE_FIREBASE_AUTH_DOMAIN=demo-pokedojo.firebaseapp.com
export VITE_FIREBASE_PROJECT_ID=demo-pokedojo
export VITE_FIREBASE_APP_ID=demo-app-id

"$@"
