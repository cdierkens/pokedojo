---
name: reading-cloud-logs
description: Use when checking why a Cloud Run job failed, what errors occurred, or tracing a specific run through logs. Also use when checking if a Cloud Scheduler cron fired or diagnosing dispatch failures.
---

# Reading Cloud Logs

## Service Details

- **Project:** `pokemon-496719`
- **Cloud Run region:** `us-central1`
- **Cloud Scheduler location:** `us-central1`
- **Service:** `pokedojo-ingest`

## Query Logs

```bash
gcloud logging read \
  'resource.type="cloud_run_revision"
   resource.labels.service_name="pokedojo-ingest"
   severity>=ERROR' \
  --project=pokemon-496719 \
  --limit=20 \
  --format="table(timestamp,severity,textPayload)" \
  --freshness=1d
```

## Common Filters

**By run ID:**
```bash
gcloud logging read \
  'resource.labels.service_name="pokedojo-ingest" jsonPayload.runId="RUN_ID"' \
  --project=pokemon-496719 --limit=50 --format=json --freshness=1d
```

**By source:**
```bash
gcloud logging read \
  'resource.labels.service_name="pokedojo-ingest" jsonPayload.source="pokebeach-articles"' \
  --project=pokemon-496719 --limit=30 --format="table(timestamp,severity,jsonPayload.message)" --freshness=6h
```

**Errors only, last hour:**
```bash
gcloud logging read \
  'resource.labels.service_name="pokedojo-ingest" severity>=ERROR' \
  --project=pokemon-496719 --limit=50 --format=json --freshness=1h
```

**Cloud Scheduler dispatch logs (did the cron fire?):**
```bash
gcloud logging read \
  'resource.labels.service_name="pokedojo-ingest" jsonPayload.mode="dispatch"' \
  --project=pokemon-496719 --limit=10 --format="table(timestamp,jsonPayload.source,jsonPayload.message)" --freshness=1d
```

**Check scheduler job execution history:**
```bash
gcloud scheduler jobs describe pokedojo-<job-name>-daily \
  --project=pokemon-496719 --location=us-central1
# Look at lastAttemptTime and status fields
```

## Rules

- Always include `--freshness` to bound the query (default `1d`)
- Always include `--limit` (default `20`)
- Use `--format=json` when you need structured data, `table(...)` for quick scans
- For dispatch issues, look at `jsonPayload.mode="dispatch"`
- For work unit issues, look at `jsonPayload.mode="work"`
- For scheduler issues, check the job's lastAttemptTime first, then dispatch logs
