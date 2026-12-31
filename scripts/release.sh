#!/usr/bin/env bash
set -euo pipefail

# Usage: pnpm release [patch|minor|major] or pnpm release vX.Y.Z
# Defaults to patch if no argument given.

if [[ $# -gt 1 || ( $# -eq 1 && -z "$1" ) ]]; then
  echo "Usage: pnpm release [patch|minor|major|vX.Y.Z]" >&2
  exit 1
fi

BUMP="${1:-patch}"

if [[ "$(git symbolic-ref --short HEAD 2>/dev/null || true)" != "main" ]]; then
  echo "release requires branch main" >&2
  exit 1
fi

if [[ -n "$(git status --porcelain)" ]]; then
  echo "release requires a clean working tree" >&2
  exit 1
fi

if ! FETCH_OUTPUT=$(git fetch origin main --tags --prune 2>&1); then
  echo "failed to fetch origin: $FETCH_OUTPUT" >&2
  exit 1
fi

ORIGIN_MAIN_SHA=$(git rev-parse origin/main 2>/dev/null || true)
HEAD_SHA=$(git rev-parse HEAD)
if [[ -z "$ORIGIN_MAIN_SHA" || "$HEAD_SHA" != "$ORIGIN_MAIN_SHA" ]]; then
  echo "HEAD does not match origin/main: HEAD=$HEAD_SHA origin/main=${ORIGIN_MAIN_SHA:-missing}" >&2
  exit 1
fi

TAG_REGEX='^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
if [[ "$BUMP" =~ $TAG_REGEX ]]; then
  TAG="$BUMP"
else
  case "$BUMP" in
    patch|minor|major) ;;
    *)
      echo "Usage: pnpm release [patch|minor|major|vX.Y.Z]" >&2
      exit 1
      ;;
  esac

  LATEST=$(git describe --tags --abbrev=0 --match 'v[0-9]*.[0-9]*.[0-9]*' origin/main 2>/dev/null || echo "v0.0.0")
  if [[ ! "$LATEST" =~ $TAG_REGEX ]]; then
    echo "latest release tag is not valid vX.Y.Z: $LATEST" >&2
    exit 1
  fi
  IFS='.' read -r MAJOR MINOR PATCH <<< "${LATEST#v}"

  case "$BUMP" in
    major) MAJOR=$((MAJOR + 1)); MINOR=0; PATCH=0 ;;
    minor) MINOR=$((MINOR + 1)); PATCH=0 ;;
    patch) PATCH=$((PATCH + 1)) ;;
  esac

  TAG="v${MAJOR}.${MINOR}.${PATCH}"
fi

if ! REMOTE_TAG=$(git ls-remote --tags origin "refs/tags/$TAG" 2>/dev/null); then
  echo "failed to list remote tags" >&2
  exit 1
fi
if [[ -n "$REMOTE_TAG" ]]; then
  echo "tag already exists on origin: $TAG" >&2
  exit 1
fi

if git rev-parse --verify --quiet "refs/tags/$TAG" >/dev/null; then
  echo "tag already exists locally: $TAG" >&2
  exit 1
fi

if ! git tag "$TAG" "$HEAD_SHA"; then
  echo "failed to create tag $TAG" >&2
  exit 1
fi

if ! git push origin "refs/tags/$TAG"; then
  git tag -d "$TAG" >/dev/null 2>&1 || true
  echo "failed to push tag $TAG" >&2
  exit 1
fi

echo "Release tag $TAG pushed for $HEAD_SHA."
echo "Track: https://github.com/cdierkens/pokedojo/actions"
