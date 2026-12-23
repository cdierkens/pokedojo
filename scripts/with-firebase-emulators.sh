#!/usr/bin/env bash
# Starts the Firebase auth + firestore emulators (with firestore.rules
# loaded), exports emulator env, runs the given command, stops emulators.
#
# Usage: bash scripts/with-firebase-emulators.sh [--client-only] <command> [args...]
#
# --client-only points only the browser (VITE_*) at the emulators, leaving
# server-side admin SDK reads on whatever Firestore the ambient credentials
# select. CI needs this: the workshop needs emulated auth/firestore, but
# glossary/articles content only exists in real dev Firestore.
set -euo pipefail

CLIENT_ONLY=0
if [ "${1:-}" = "--client-only" ]; then
  CLIENT_ONLY=1
  shift
fi

EMULATOR_PID=""

collect_descendants() {
  local pid=$1
  echo "$pid"
  local child
  for child in $(pgrep -P "$pid" 2>/dev/null || true); do
    collect_descendants "$child"
  done
}

cleanup() {
  [ -n "$EMULATOR_PID" ] || return 0
  local pids
  pids=$(collect_descendants "$EMULATOR_PID" 2>/dev/null || true)
  [ -n "$pids" ] || return 0
  echo "Stopping Firebase emulators (PID: $EMULATOR_PID)..."
  kill $pids 2>/dev/null || true
  local attempt alive pid
  for attempt in $(seq 1 50); do
    alive=0
    for pid in $pids; do
      if kill -0 "$pid" 2>/dev/null; then
        alive=1
        break
      fi
    done
    if [ "$alive" -eq 0 ]; then
      break
    fi
    sleep 0.2
  done
  for pid in $pids; do
    if kill -0 "$pid" 2>/dev/null; then
      echo "Firebase emulators did not stop after 10s; sending SIGKILL."
      kill -9 $pids 2>/dev/null || true
      break
    fi
  done
  wait "$EMULATOR_PID" 2>/dev/null || true
}
trap cleanup EXIT

echo "=== Starting Firebase emulators (auth + firestore) ==="
pnpm exec firebase emulators:start --only auth,firestore --project demo-pokedojo \
  > /tmp/firebase-emulators.log 2>&1 &
EMULATOR_PID=$!

wait_for() {
  local url=$1 label=$2 tries=180
  echo "Waiting for $label..."
  until curl -sf "$url" > /dev/null; do
    tries=$((tries - 1))
    if [ "$tries" -le 0 ]; then
      echo "Timed out waiting for $label" >&2
      echo "--- /tmp/firebase-emulators.log ---" >&2
      cat /tmp/firebase-emulators.log >&2 || true
      exit 1
    fi
    sleep 1
  done
}

wait_for http://127.0.0.1:8080 "firestore emulator on 8080"
wait_for http://127.0.0.1:9099 "auth emulator on 9099"
echo "Emulators ready."

if [ "$CLIENT_ONLY" -eq 0 ]; then
  export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
  export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
  export GOOGLE_CLOUD_PROJECT=demo-pokedojo
  export GCLOUD_PROJECT=demo-pokedojo
fi

export VITE_FIREBASE_EMULATOR=1
export VITE_FIREBASE_API_KEY=demo-api-key
export VITE_FIREBASE_AUTH_DOMAIN=demo-pokedojo.firebaseapp.com
export VITE_FIREBASE_PROJECT_ID=demo-pokedojo
export VITE_FIREBASE_APP_ID=demo-app-id

"$@"
