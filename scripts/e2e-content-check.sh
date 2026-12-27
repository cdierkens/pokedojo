#!/usr/bin/env bash
# Check whether the latest main-push e2e-content run succeeded for a commit.
# Usage: scripts/e2e-content-check.sh [--wait] <sha>
# REPO defaults to $GITHUB_REPOSITORY, then `gh repo view`.
set -euo pipefail

WAIT=0
if [[ "${1:-}" == "--wait" ]]; then
  WAIT=1
  shift
fi

SHA="${1:-}"
if [[ -z "$SHA" ]]; then
  echo "Usage: $0 [--wait] <sha>" >&2
  exit 2
fi

for cmd in gh jq; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Refusing to check e2e-content: '$cmd' is required on PATH." >&2
    exit 1
  fi
done

REPO="${REPO:-${GITHUB_REPOSITORY:-}}"
if [[ -z "$REPO" ]]; then
  REPO=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
fi

MAX_WAIT_SECONDS="${MAX_WAIT_SECONDS:-2400}"
NO_RUN_GRACE_SECONDS="${NO_RUN_GRACE_SECONDS:-120}"
POLL_SECONDS="${POLL_SECONDS:-20}"
LAST_ERROR=""
RUN_STATE="none"

api_error_is_fatal() {
  local msg="$1"
  if [[ "$msg" =~ (rate[[:space:]]*limit|secondary rate|abuse detection) ]]; then
    return 1
  fi
  [[ "$msg" =~ (HTTP[[:space:]]+(401|403|404)|Not Found|Forbidden|Requires authentication|Resource not accessible) ]]
}

fetch_run_state() {
  local err raw latest
  err=$(mktemp)
  if ! raw=$(gh api "/repos/$REPO/actions/workflows/e2e-content.yml/runs?head_sha=$SHA&event=push&per_page=50" 2>"$err"); then
    LAST_ERROR=$(cat "$err")
    rm -f "$err"
    return 1
  fi
  rm -f "$err"
  latest=$(jq -c '[.workflow_runs[]] | sort_by(.run_started_at // .created_at) | last // empty' <<<"$raw")
  if [[ -z "$latest" ]]; then
    RUN_STATE="none"
    return 0
  fi
  RUN_STATE=$(jq -r '
    if (.status == "queued" or .status == "in_progress") then "in_progress"
    else "completed:" + (.conclusion // "unknown")
    end' <<<"$latest")
}

deadline=$(( $(date +%s) + MAX_WAIT_SECONDS ))
no_run_since=""

while :; do
  if [[ "$WAIT" -eq 1 && "$(date +%s)" -ge "$deadline" ]]; then
    echo "Timed out waiting for e2e-content on $SHA (state: $RUN_STATE)" >&2
    exit 1
  fi

  if ! fetch_run_state; then
    if [[ "$WAIT" -eq 0 ]] || api_error_is_fatal "$LAST_ERROR"; then
      echo "Failed to read e2e-content runs for $SHA: $LAST_ERROR" >&2
      exit 1
    fi
    sleep 10
    continue
  fi

  if [[ "$RUN_STATE" == "completed:success" ]]; then
    echo "e2e-content succeeded for $SHA"
    exit 0
  fi

  if [[ "$RUN_STATE" == "in_progress" ]]; then
    if [[ "$WAIT" -eq 0 ]]; then
      echo "e2e-content for $SHA is still running" >&2
      exit 1
    fi
    sleep "$POLL_SECONDS"
    continue
  fi

  if [[ "$RUN_STATE" == "none" ]]; then
    if [[ "$WAIT" -eq 0 ]]; then
      echo "No e2e-content push run found for $SHA" >&2
      exit 1
    fi
    if [[ -z "$no_run_since" ]]; then
      no_run_since=$(date +%s)
    elif [[ $(( $(date +%s) - no_run_since )) -ge "$NO_RUN_GRACE_SECONDS" ]]; then
      echo "No e2e-content push run found for $SHA after ${NO_RUN_GRACE_SECONDS}s" >&2
      exit 1
    fi
    sleep "$POLL_SECONDS"
    continue
  fi

  echo "Latest e2e-content run for $SHA concluded ${RUN_STATE#completed:}" >&2
  exit 1
done
