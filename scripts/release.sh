#!/usr/bin/env bash
set -euo pipefail

# Usage: pnpm release [patch|minor|major] or pnpm release v1.2.3
# Defaults to patch if no argument given.

BUMP="${1:-patch}"

# If already a vX.Y.Z tag, use it directly
if [[ "$BUMP" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  TAG="$BUMP"
else
  # Get latest tag, default to v0.0.0 if none
  LATEST=$(git describe --tags --abbrev=0 2>/dev/null || echo "v0.0.0")
  IFS='.' read -r MAJOR MINOR PATCH <<< "${LATEST#v}"

  case "$BUMP" in
    major) MAJOR=$((MAJOR + 1)); MINOR=0; PATCH=0 ;;
    minor) MINOR=$((MINOR + 1)); PATCH=0 ;;
    patch) PATCH=$((PATCH + 1)) ;;
    *) echo "Usage: pnpm release [patch|minor|major|vX.Y.Z]"; exit 1 ;;
  esac

  TAG="v${MAJOR}.${MINOR}.${PATCH}"
fi

CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD)
if [[ "$CURRENT_BRANCH" != "main" ]]; then
  echo "Refusing to release from $CURRENT_BRANCH: switch to main first." >&2
  exit 1
fi
if [[ -n "$(git status --porcelain)" ]]; then
  echo "Refusing to release with a dirty working tree." >&2
  exit 1
fi

git fetch --quiet origin main
if [[ "$(git rev-parse HEAD)" != "$(git rev-parse FETCH_HEAD)" ]]; then
  echo "Refusing to release: local main is not at origin/main. Pull or push first." >&2
  exit 1
fi

REPO=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
SHA=$(git rev-parse HEAD)
echo "⏳ Waiting for CI check Success on $SHA..."
for attempt in $(seq 1 90); do
  conclusion=$(gh api "/repos/$REPO/commits/$SHA/check-runs?check_name=Success&filter=latest&per_page=10" --jq '[.check_runs[] | select(.name == "Success")][0].conclusion // empty' 2>/dev/null || true)
  if [[ "$conclusion" == "success" ]]; then
    break
  fi
  if [[ "$conclusion" == "failure" || "$conclusion" == "cancelled" || "$conclusion" == "timed_out" || "$conclusion" == "action_required" ]]; then
    echo "Refusing to release: CI check Success concluded $conclusion for $SHA." >&2
    exit 1
  fi
  if [[ "$attempt" -eq 90 ]]; then
    echo "Refusing to release: timed out waiting for CI check Success on $SHA." >&2
    exit 1
  fi
  sleep 20
done

echo "🏷️  Tagging $TAG and pushing..."
git tag "$TAG"
git push origin "$TAG"

echo "🚀 Release $TAG pushed — production deploy will start shortly."
echo "   Track: https://github.com/cdierkens/pokedojo/actions"
