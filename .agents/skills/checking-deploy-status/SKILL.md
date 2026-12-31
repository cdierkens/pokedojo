---
name: checking-deploy-status
description: Use when you need to know if code is deployed, what commit is live, or whether a merge has reached production.
---

# Checking Deploy Status

## What's Deployed?

The ingest service deploys via the `Deploy Ingest` job in `.github/workflows/main.yml` on push to `main`. Check the latest deploy:

```bash
gh run list --workflow=main.yml --limit=5 --json conclusion,headSha,updatedAt,name | cat
```

Or check a specific run:

```bash
gh run list --workflow=main.yml --limit=1 --json databaseId -q '.[0].databaseId' | xargs gh run view --json jobs | cat
```

## Which Web Service Is Live?

`pokedojo.pro` is served by Cloud Run `pokedojo-web-prod`, which is deployed **only** by `release.yml` when a `vX.Y.Z` tag is pushed. CI on `main` deploys `pokedojo-web-dev`. Merging to `main` does not change what users see — tag a release from clean `main` equal to freshly fetched `origin/main`:

```bash
pnpm release patch   # or: pnpm release minor|major|vX.Y.Z
gh run list --workflow=release.yml --limit=1 | cat
```

`pnpm release` rejects dirty, stale, or non-main checkouts and existing local or remote tags. Malformed or non-`vX.Y.Z` tags fail the pre-auth guard, and tag commits not on `origin/main` fail before WIF auth. The release workflow waits for `production` environment approval before deploying and requires the tag commit to be an ancestor of `origin/main`; approve the deployment in GitHub Actions when prompted. Any data migration that the web code must understand needs a prod release *before* the destructive step.

## Is Main Up to Date Locally?

```bash
git fetch origin && git log --oneline origin/main..HEAD
```

If empty, local is up to date. If it shows commits, you have unpushed work.

## Has a PR Been Merged?

```bash
gh pr view <number> --json state,mergedAt,mergeCommit
```

## Is The Service Healthy?

```bash
SERVICE_URL=$(gcloud run services describe pokedojo-ingest --region=us-central1 --project=pokemon-496719 --format='value(status.url)')
curl -s "$SERVICE_URL/health"
```

## Rules

- Always `git fetch origin` before comparing branches
- Never assume a merge means deployed — check the workflow run
- If deploy failed, use `reading-cloud-logs` to understand why
