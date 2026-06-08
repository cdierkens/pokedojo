---
name: checking-deploy-status
description: Use when you need to know if code is deployed, what commit is live, or whether a merge has reached production.
---

# Checking Deploy Status

## What's Deployed?

The ingest service deploys via the `Deploy Ingest` job in `.github/workflows/ci.yml` on push to `main`. Check the latest deploy:

```bash
gh run list --workflow=ci.yml --limit=5 --json conclusion,headSha,updatedAt,name | cat
```

Or check a specific run:

```bash
gh run list --workflow=ci.yml --limit=1 --json databaseId -q '.[0].databaseId' | xargs gh run view --json jobs | cat
```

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
SERVICE_URL=$(gcloud run services describe pokedojo-ingest --region=us-east4 --project=pokemon-496719 --format='value(status.url)')
curl -s "$SERVICE_URL/health"
```

## Rules

- Always `git fetch origin` before comparing branches
- Never assume a merge means deployed — check the workflow run
- If deploy failed, use `reading-cloud-logs` to understand why
