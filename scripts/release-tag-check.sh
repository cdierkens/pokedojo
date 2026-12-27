#!/usr/bin/env bash
# Validate the release tag format (vMAJOR.MINOR.PATCH without leading zeros).
set -euo pipefail

TAG="${1:-}"
if [[ ! "$TAG" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
  echo "Release tag '$TAG' must match vX.Y.Z without leading zeros" >&2
  exit 1
fi
