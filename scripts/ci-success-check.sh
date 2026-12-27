#!/usr/bin/env bash
# Check whether the required CI "Success" check-run passed for a commit.
# Usage: scripts/ci-success-check.sh [--wait] <sha>
# REPO defaults to $GITHUB_REPOSITORY, then `gh repo view`.
set -euo pipefail

CHECK_NAME="Success"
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
    echo "Refusing to check CI: '$cmd' is required on PATH." >&2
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
conclusion=""
CI_SUITE_IDS="[]"
CI_RUN_STATE="none"
CI_RUN_STARTED=""

api_error_is_fatal() {
  local msg="$1"
  if [[ "$msg" =~ (rate[[:space:]]*limit|secondary rate|abuse detection) ]]; then
    return 1
  fi
  [[ "$msg" =~ (HTTP[[:space:]]+(401|403|404)|Not Found|Forbidden|Requires authentication|Resource not accessible) ]]
}

fetch_ci_runs() {
  local err raw latest
  err=$(mktemp)
  if ! raw=$(gh api "/repos/$REPO/actions/workflows/ci.yml/runs?head_sha=$SHA&event=push&per_page=50" 2>"$err"); then
    LAST_ERROR=$(cat "$err")
    rm -f "$err"
    return 1
  fi
  rm -f "$err"
  latest=$(jq -c '[.workflow_runs[]] | sort_by(.run_started_at // .created_at) | last // empty' <<<"$raw")
  if [[ -z "$latest" ]]; then
    CI_SUITE_IDS="[]"
    CI_RUN_STATE="none"
    CI_RUN_STARTED=""
    return 0
  fi
  CI_SUITE_IDS=$(jq -c '[.check_suite_id] | map(select(. != null)) | unique' <<<"$latest")
  CI_RUN_STARTED=$(jq -r '.run_started_at // .created_at // ""' <<<"$latest")
  CI_RUN_STATE=$(jq -r '
    if (.status == "queued" or .status == "in_progress") then "in_progress"
    else "completed:" + (.conclusion // "unknown")
    end' <<<"$latest")
}

fetch_conclusion() {
  local err jq_filter
  err=$(mktemp)
  jq_filter="[.check_runs[] | select(.name == \"$CHECK_NAME\" and (.check_suite.id as \$sid | $CI_SUITE_IDS | index(\$sid) != null) and (.started_at != null) and (.started_at >= \"$CI_RUN_STARTED\"))] | sort_by(.started_at) | last | .conclusion // empty"
  if conclusion=$(gh api "/repos/$REPO/commits/$SHA/check-runs?check_name=$CHECK_NAME&filter=all&per_page=100" \
    --jq "$jq_filter" 2>"$err"); then
    rm -f "$err"
    return 0
  fi
  LAST_ERROR=$(cat "$err")
  rm -f "$err"
  return 1
}

deadline=$(( $(date +%s) + MAX_WAIT_SECONDS ))
no_run_since=""

while :; do
  if [[ "$WAIT" -eq 1 && "$(date +%s)" -ge "$deadline" ]]; then
    echo "Timed out waiting for check $CHECK_NAME on $SHA (CI run state: $CI_RUN_STATE, latest conclusion: ${conclusion:-missing})" >&2
    exit 1
  fi

  if ! fetch_ci_runs; then
    if [[ "$WAIT" -eq 0 ]] || api_error_is_fatal "$LAST_ERROR"; then
      echo "Failed to read CI runs for $SHA: $LAST_ERROR" >&2
      exit 1
    fi
    sleep 10
    continue
  fi

  if ! fetch_conclusion; then
    if [[ "$WAIT" -eq 0 ]] || api_error_is_fatal "$LAST_ERROR"; then
      echo "Failed to read check runs for $SHA: $LAST_ERROR" >&2
      exit 1
    fi
    sleep 10
    continue
  fi

  if [[ "$CI_RUN_STATE" == "in_progress" ]]; then
    if [[ "$WAIT" -eq 1 ]]; then
      sleep "$POLL_SECONDS"
      continue
    fi
    echo "CI workflow for $SHA is still running; wait for it to complete before checking $CHECK_NAME" >&2
    exit 1
  fi

  if [[ "$conclusion" == "success" ]]; then
    echo "Check $CHECK_NAME succeeded for $SHA"
    exit 0
  fi

  if [[ "$CI_RUN_STATE" == "none" && -z "$conclusion" ]]; then
    if [[ -z "$no_run_since" ]]; then
      no_run_since=$(date +%s)
    elif [[ $(( $(date +%s) - no_run_since )) -ge "$NO_RUN_GRACE_SECONDS" ]]; then
      echo "No CI workflow run found for $SHA after ${NO_RUN_GRACE_SECONDS}s" >&2
      exit 1
    fi
  else
    no_run_since=""
  fi

  if [[ -n "$conclusion" ]]; then
    echo "Required check $CHECK_NAME did not succeed for $SHA (latest conclusion: $conclusion, CI run state: $CI_RUN_STATE)" >&2
    exit 1
  fi

  if [[ "$WAIT" -eq 0 ]]; then
    echo "Required check $CHECK_NAME has not completed for $SHA (CI run state: $CI_RUN_STATE)" >&2
    exit 1
  fi

  if [[ "$CI_RUN_STATE" == completed:* ]]; then
    echo "CI workflow for $SHA concluded ${CI_RUN_STATE#completed:} without a passing $CHECK_NAME check" >&2
    exit 1
  fi

  sleep "$POLL_SECONDS"
done
