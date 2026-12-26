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

REPO="${REPO:-${GITHUB_REPOSITORY:-}}"
if [[ -z "$REPO" ]]; then
  REPO=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
fi

MAX_WAIT_SECONDS="${MAX_WAIT_SECONDS:-2400}"
POLL_SECONDS="${POLL_SECONDS:-20}"
MAX_API_RETRIES=3
LAST_ERROR=""
conclusion=""

api_error_is_fatal() {
  local msg="$1"
  [[ "$msg" =~ (HTTP[[:space:]]+(401|403|404)|Not Found|Forbidden|Requires authentication|Resource not accessible) ]]
}

fetch_conclusion() {
  local err
  err=$(mktemp)
  if conclusion=$(gh api "/repos/$REPO/commits/$SHA/check-runs?check_name=$CHECK_NAME&filter=latest&per_page=10" \
    --jq "[.check_runs[] | select(.name == \"$CHECK_NAME\")][0].conclusion // empty" 2>"$err"); then
    rm -f "$err"
    return 0
  fi
  LAST_ERROR=$(cat "$err")
  rm -f "$err"
  return 1
}

ci_in_progress() {
  local err count
  err=$(mktemp)
  if ! count=$(gh api "/repos/$REPO/actions/workflows/ci.yml/runs?head_sha=$SHA&per_page=20" \
    --jq '[.workflow_runs[] | select(.status == "queued" or .status == "in_progress")] | length' 2>"$err"); then
    LAST_ERROR=$(cat "$err")
    rm -f "$err"
    return 2
  fi
  rm -f "$err"
  [[ "$count" -gt 0 ]]
}

deadline=$(( $(date +%s) + MAX_WAIT_SECONDS ))
api_failures=0

while :; do
  if ! fetch_conclusion; then
    if [[ "$WAIT" -eq 0 ]] || api_error_is_fatal "$LAST_ERROR"; then
      echo "Failed to read check runs for $SHA: $LAST_ERROR" >&2
      exit 1
    fi
    api_failures=$((api_failures + 1))
    if [[ "$api_failures" -ge "$MAX_API_RETRIES" ]]; then
      echo "Failed to read check runs for $SHA after $api_failures attempts: $LAST_ERROR" >&2
      exit 1
    fi
    sleep 5
    continue
  fi
  api_failures=0

  if [[ "$conclusion" == "success" ]]; then
    echo "Check $CHECK_NAME succeeded for $SHA"
    exit 0
  fi

  if [[ -n "$conclusion" ]]; then
    if [[ "$WAIT" -eq 1 ]]; then
      rc=0
      ci_in_progress || rc=$?
      if [[ "$rc" -eq 2 ]]; then
        if api_error_is_fatal "$LAST_ERROR"; then
          echo "Failed to read CI runs for $SHA: $LAST_ERROR" >&2
          exit 1
        fi
        api_failures=$((api_failures + 1))
        if [[ "$api_failures" -ge "$MAX_API_RETRIES" ]]; then
          echo "Failed to read CI runs for $SHA after $api_failures attempts: $LAST_ERROR" >&2
          exit 1
        fi
        sleep 5
        continue
      elif [[ "$rc" -eq 1 ]]; then
        echo "Required check $CHECK_NAME did not succeed for $SHA (latest conclusion: $conclusion)" >&2
        exit 1
      fi
    else
      echo "Required check $CHECK_NAME did not succeed for $SHA (latest conclusion: $conclusion)" >&2
      exit 1
    fi
  fi

  if [[ "$WAIT" -eq 0 ]]; then
    echo "Required check $CHECK_NAME has not completed for $SHA (latest conclusion: ${conclusion:-missing})" >&2
    exit 1
  fi

  if [[ "$(date +%s)" -ge "$deadline" ]]; then
    echo "Timed out waiting for check $CHECK_NAME on $SHA${conclusion:+ (latest conclusion: $conclusion)}" >&2
    exit 1
  fi
  sleep "$POLL_SECONDS"
done
