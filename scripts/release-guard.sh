#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 2 || -z "${1:-}" || -z "${2:-}" ]]; then
  echo "Usage: scripts/release-guard.sh <tag> <sha>" >&2
  exit 2
fi

TAG="$1"
SHA="$2"

if [[ ! "$TAG" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
  echo "Release tag '$TAG' must match vX.Y.Z without leading zeros" >&2
  exit 1
fi

if ! git fetch --no-tags origin main:refs/remotes/origin/main >/dev/null 2>&1; then
  echo "failed to fetch origin main" >&2
  exit 1
fi

if ! RESOLVED_SHA=$(git rev-parse --verify "${SHA}^{commit}" 2>/dev/null); then
  echo "Release sha '$SHA' does not resolve to a commit" >&2
  exit 1
fi

if ! git merge-base --is-ancestor "$RESOLVED_SHA" refs/remotes/origin/main; then
  echo "Release commit $RESOLVED_SHA is not an ancestor of origin/main" >&2
  exit 1
fi

SHORT_SHA=$(git rev-parse --short "$RESOLVED_SHA")
echo "Release tag $TAG points at $SHORT_SHA on origin/main."
