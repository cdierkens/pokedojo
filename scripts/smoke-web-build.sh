#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: scripts/smoke-web-build.sh <web-out-dir>" >&2
  exit 2
fi

out_dir="$1"
port="${SMOKE_PORT:-4173}"
timeout_seconds="${SMOKE_STARTUP_TIMEOUT_SECONDS:-30}"

server_js="$out_dir/server.js"
build_entry="$out_dir/build/server/index.js"

if [[ ! -f "$server_js" ]]; then
  echo "Missing server file: $server_js" >&2
  exit 1
fi

if [[ ! -f "$build_entry" ]]; then
  echo "Missing build server entry: $build_entry" >&2
  exit 1
fi

tmp_dir="$(mktemp -d)"
log_file="$tmp_dir/server.log"
headers_file="$tmp_dir/headers.txt"
body_file="$tmp_dir/body.html"
csp_file="$tmp_dir/csp.txt"
pid=""

cleanup() {
  if [[ -n "$pid" ]]; then
    kill "$pid" 2>/dev/null || true
    local waited=0
    while kill -0 "$pid" 2>/dev/null && (( waited < 20 )); do
      sleep 0.1
      waited=$((waited + 1))
    done
    if kill -0 "$pid" 2>/dev/null; then
      kill -9 "$pid" 2>/dev/null || true
    fi
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf "$tmp_dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

(
  cd "$out_dir"
  exec env NODE_ENV=production PORT="$port" node server.js
) >"$log_file" 2>&1 &
pid=$!

print_log_and_fail() {
  local message="$1"
  echo "$message" >&2
  cat "$log_file" >&2
  exit 1
}

deadline=$((SECONDS + timeout_seconds))
status="000"
ready=false

while (( SECONDS < deadline )); do
  if ! kill -0 "$pid" 2>/dev/null; then
    print_log_and_fail "Built server exited before becoming ready."
  fi
  status="$(curl -sS --max-time 2 -o "$body_file" -D "$headers_file" -w '%{http_code}' "http://127.0.0.1:$port/privacy" 2>/dev/null || true)"
  if [[ "$status" =~ ^[1-5][0-9][0-9]$ ]]; then
    ready=true
    break
  fi
  sleep 0.25
done

if [[ "$ready" != true ]]; then
  print_log_and_fail "Timed out waiting for built server on port $port."
fi

if [[ "$status" != "200" ]]; then
  print_log_and_fail "Expected HTTP 200 from /privacy but got $status."
fi

grep -i '^content-security-policy:' "$headers_file" > "$csp_file" || true
if ! grep -q "default-src 'self'" "$csp_file"; then
  print_log_and_fail "Response Content-Security-Policy is missing default-src 'self'."
fi

if ! grep -Fq "Privacy notice" "$body_file"; then
  print_log_and_fail 'Response body is missing "Privacy notice".'
fi

echo "Built server smoke check passed: /privacy returned 200."
