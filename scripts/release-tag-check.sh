#!/usr/bin/env bash
# Validate the release tag format (vMAJOR.MINOR.PATCH).
set -euo pipefail

TAG="${1:-}"
if [[ ! "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Release tag '$TAG' must match vX.Y.Z" >&2
  exit 1
fi
