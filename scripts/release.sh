#!/usr/bin/env bash
set -euo pipefail

# Usage: pnpm release [patch|minor|major] or pnpm release v1.2.3
# Defaults to patch if no argument given.

BUMP="${1:-patch}"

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
MAIN_TIP=$(git rev-parse FETCH_HEAD)
if [[ "$(git rev-parse HEAD)" != "$MAIN_TIP" ]]; then
  echo "Refusing to release: local main is not at origin/main. Pull or push first." >&2
  exit 1
fi
git fetch --quiet --tags origin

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

if git ls-remote --tags origin "refs/tags/$TAG" | grep -q .; then
  echo "Refusing to release: tag $TAG already exists on origin." >&2
  exit 1
fi
if git rev-parse -q --verify "refs/tags/$TAG" >/dev/null; then
  echo "Refusing to release: local tag $TAG already exists." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SHA=$(git rev-parse HEAD)
echo "⏳ Waiting for CI check Success on $SHA..."
if ! bash "$SCRIPT_DIR/ci-success-check.sh" --wait "$SHA"; then
  echo "Refusing to release: CI check Success has not passed for $SHA." >&2
  exit 1
fi

git fetch --quiet origin main
if [[ "$(git rev-parse HEAD)" != "$(git rev-parse FETCH_HEAD)" ]]; then
  echo "Refusing to release: origin/main moved while waiting for CI. Pull and retry." >&2
  exit 1
fi

TAG_PUSHED=0
cleanup_tag() {
  if [[ "$TAG_PUSHED" -ne 1 ]]; then
    git tag -d "$TAG" >/dev/null 2>&1 || true
  fi
}
trap cleanup_tag EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "🏷️  Tagging $TAG and pushing..."
git tag "$TAG"
if ! git push origin "$TAG"; then
  echo "Tag push failed; deleting local tag $TAG." >&2
  exit 1
fi
TAG_PUSHED=1
trap - EXIT INT TERM

echo "🚀 Release $TAG pushed — production deploy will start shortly."
echo "   Track: https://github.com/cdierkens/pokedojo/actions"
