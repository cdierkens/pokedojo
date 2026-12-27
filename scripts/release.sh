#!/usr/bin/env bash
set -euo pipefail

# Usage: pnpm release [patch|minor|major] or pnpm release v1.2.3
# Defaults to patch if no argument given.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUMP="${1:-patch}"

for cmd in git gh jq; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Refusing to release: '$cmd' is required on PATH." >&2
    exit 1
  fi
done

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

SHA=$(git rev-parse HEAD)
TAG_MAP=""
refresh_tag_map() {
  if ! TAG_MAP=$(bash "$SCRIPT_DIR/release-tags.sh"); then
    echo "Refusing to release: could not query origin tags." >&2
    exit 1
  fi
}
refresh_tag_map

# If already a vX.Y.Z tag, use it directly; otherwise bump the highest semver tag on origin reachable from HEAD.
if [[ "$BUMP" == v* ]]; then
  TAG="$BUMP"
else
  LATEST=""
  while IFS=$'\t' read -r tag_ref tag_sha; do
    candidate="${tag_ref#refs/tags/}"
    if ! bash "$SCRIPT_DIR/release-tag-check.sh" "$candidate" >/dev/null 2>&1; then
      continue
    fi
    rc=0
    git merge-base --is-ancestor "$tag_sha" HEAD || rc=$?
    if [[ "$rc" -eq 0 ]]; then
      LATEST="$candidate"
      break
    fi
    if [[ "$rc" -gt 1 ]]; then
      echo "Refusing to release: cannot test ancestry of tag $candidate ($tag_sha)." >&2
      exit 1
    fi
  done < <(printf '%s\n' "$TAG_MAP" | sort -rV)
  LATEST="${LATEST:-v0.0.0}"
  IFS='.' read -r MAJOR MINOR PATCH <<< "${LATEST#v}"
  MAJOR=$((10#$MAJOR))
  MINOR=$((10#$MINOR))
  PATCH=$((10#$PATCH))

  case "$BUMP" in
    major) MAJOR=$((MAJOR + 1)); MINOR=0; PATCH=0 ;;
    minor) MINOR=$((MINOR + 1)); PATCH=0 ;;
    patch) PATCH=$((PATCH + 1)) ;;
    *) echo "Usage: pnpm release [patch|minor|major|vX.Y.Z]"; exit 1 ;;
  esac

  TAG="v${MAJOR}.${MINOR}.${PATCH}"
fi

if ! bash "$SCRIPT_DIR/release-tag-check.sh" "$TAG"; then
  exit 1
fi

remote_tag_absent() {
  local out
  if ! out=$(git ls-remote --tags origin "refs/tags/$TAG"); then
    echo "Refusing to release: could not query origin tags." >&2
    return 1
  fi
  if [[ -n "$out" ]]; then
    echo "Refusing to release: tag $TAG already exists on origin." >&2
    return 1
  fi
}

release_tags_at_head() {
  local tag_ref tag_sha candidate
  while IFS=$'\t' read -r tag_ref tag_sha; do
    if [[ "$tag_sha" != "$SHA" ]]; then
      continue
    fi
    candidate="${tag_ref#refs/tags/}"
    if bash "$SCRIPT_DIR/release-tag-check.sh" "$candidate" >/dev/null 2>&1; then
      echo "$candidate"
    fi
  done <<< "$TAG_MAP"
}

check_head_untagged() {
  local existing
  existing=$(release_tags_at_head)
  if [[ -n "$existing" ]]; then
    echo "Refusing to release: commit $SHA already has release tag(s): $(echo "$existing" | tr '\n' ' ')" >&2
    exit 1
  fi
}

if git rev-parse -q --verify "refs/tags/$TAG" >/dev/null; then
  echo "Refusing to release: local tag $TAG already exists." >&2
  exit 1
fi
remote_tag_absent
check_head_untagged

echo "⏳ Waiting for CI check Success and e2e-content on $SHA..."
if ! bash "$SCRIPT_DIR/ci-success-check.sh" --wait "$SHA"; then
  echo "Refusing to release: CI check Success has not passed for $SHA." >&2
  exit 1
fi
if ! bash "$SCRIPT_DIR/e2e-content-check.sh" --wait "$SHA"; then
  echo "Refusing to release: e2e-content has not passed for $SHA." >&2
  exit 1
fi

git fetch --quiet origin main
if [[ "$(git rev-parse HEAD)" != "$SHA" || "$(git rev-parse FETCH_HEAD)" != "$SHA" ]]; then
  echo "Refusing to release: main or HEAD changed while waiting for CI. Pull and retry." >&2
  exit 1
fi
refresh_tag_map
if git rev-parse -q --verify "refs/tags/$TAG" >/dev/null; then
  echo "Refusing to release: local tag $TAG appeared while waiting for CI." >&2
  exit 1
fi
remote_tag_absent
check_head_untagged

TAG_CREATED=0
TAG_PUSHED=0
cleanup_tag() {
  if [[ "$TAG_CREATED" -eq 1 && "$TAG_PUSHED" -ne 1 ]]; then
    git tag -d "$TAG" >/dev/null 2>&1 || true
  fi
}
trap cleanup_tag EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "🏷️  Tagging $TAG and pushing..."
git tag "$TAG"
TAG_CREATED=1
push_output=""
if ! push_output=$(git push origin "$TAG" 2>&1); then
  echo "$push_output" >&2
  echo "Tag push failed; deleting local tag $TAG." >&2
  exit 1
fi
if grep -q 'Everything up-to-date' <<<"$push_output"; then
  echo "Refusing to treat an up-to-date push as a release: tag $TAG already existed on origin." >&2
  exit 1
fi
TAG_PUSHED=1
trap - EXIT INT TERM

echo "🚀 Release $TAG pushed — production deploy will start shortly."
echo "   Track: https://github.com/cdierkens/pokedojo/actions"
