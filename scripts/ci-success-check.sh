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

fetch_conclusion() {
  local err
  err=$(mktemp)
  if ! conclusion=$(gh api "/repos/$REPO/commits/$SHA/check-runs?check_name=$CHECK_NAME&filter=latest&per_page=10" \
    --jq "[.check_runs[] | select(.name == \"$CHECK_NAME\")][0].conclusion // empty" 2>"$err"); then
    echo "Failed to read check runs for $SHA: $(cat "$err")" >&2
    rm -f "$err"
    return 1
  fi
  rm -f "$err"
}

ci_in_progress() {
  local status
  status=$(gh api "/repos/$REPO/commits/$SHA/check-suites?per_page=1" --jq '.check_suites[0].status // empty' 2>/dev/null || true)
  [[ "$status" == "queued" || "$status" == "in_progress" ]]
}

ATTEMPTS=1
if [[ "$WAIT" -eq 1 ]]; then
  ATTEMPTS=90
fi

for ((attempt = 1; attempt <= ATTEMPTS; attempt++)); do
  if ! fetch_conclusion; then
    exit 1
  fi
  if [[ "$conclusion" == "success" ]]; then
    echo "Check $CHECK_NAME succeeded for $SHA"
    exit 0
  fi
  if [[ -n "$conclusion" ]]; then
    if [[ "$WAIT" -eq 1 ]] && ci_in_progress; then
      : # a rerun for the same commit is still running; keep waiting
    else
      echo "Required check $CHECK_NAME did not succeed for $SHA (latest conclusion: $conclusion)" >&2
      exit 1
    fi
  fi
  if [[ "$attempt" -eq "$ATTEMPTS" ]]; then
    echo "Timed out waiting for check $CHECK_NAME on $SHA${conclusion:+ (latest conclusion: $conclusion)}" >&2
    exit 1
  fi
  sleep 20
done
