#!/usr/bin/env bash
# Emit "<ref>\t<commit-sha>" for every remote v* tag, peeling annotated tags to
# their commit. Used by release.sh and the main-defined release workflow.
set -euo pipefail

if ! refs=$(git ls-remote --tags origin 'refs/tags/v*'); then
  echo "Failed to list origin tags" >&2
  exit 1
fi

printf '%s\n' "$refs" | awk '
  {
    sha=$1; ref=$2;
    if (ref ~ /\^\{\}$/) { peeled[substr(ref,1,length(ref)-3)] = sha }
    else { direct[ref] = sha }
  }
  END { for (ref in direct) { sha = (ref in peeled) ? peeled[ref] : direct[ref]; print ref "\t" sha } }
'
