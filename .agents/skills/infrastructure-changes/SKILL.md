---
name: infrastructure-changes
description: Use when modifying Cloud Run config, schedulers, queues, IAM, or any GCP resource. Forces Pulumi IAC — bans gcloud mutations.
---

# Infrastructure Changes

## The Rule

**ALL infrastructure changes go through Pulumi.** No exceptions.

- ❌ `gcloud scheduler jobs create ...`
- ❌ `gcloud run services update ...`
- ❌ `gcloud tasks queues update ...`
- ✅ Edit `infra/ingest.ts` → commit → deploy via CI

## Files

- `infra/ingest.ts` — Queues, schedulers, Cloud Run, IAM for ingest
- `infra/web.ts` — Cloud Run for web app
- `infra/cicd.ts` — Deploy SA, IAM for CI
- `infra/analytics.ts` — Log sinks, BQ datasets
- `infra/index.ts` — Stack entrypoint

## Common Changes

**Add a Cloud Scheduler job:**
```typescript
new gcp.cloudscheduler.Job("my-source-daily", {
    name: "my-source-daily",
    schedule: "0 6 * * *",  // 6am UTC daily
    timeZone: "UTC",
    region: region,
    httpTarget: {
        uri: pulumi.interpolate`${serviceUrl}/dispatch`,
        httpMethod: "POST",
        body: Buffer.from(JSON.stringify({ source: "my-source" })).toString("base64"),
        headers: { "Content-Type": "application/json" },
        oidcToken: { serviceAccountEmail: ingestSa.email },
    },
});
```

**Add a Cloud Tasks queue:**
```typescript
new gcp.cloudtasks.Queue("pokedojo-ingest-mysource", {
    name: "pokedojo-ingest-mysource",
    location: region,
    rateLimits: { maxDispatchesPerSecond: 1, maxConcurrentDispatches: 2 },
    retryConfig: { maxAttempts: 3, minBackoff: "10s", maxBackoff: "300s", maxDoublings: 4 },
});
```

## Deploy

Infrastructure deploys via GitHub Actions on push to `main` (CI runs `pulumi up`).

## Reading gcloud is OK

`gcloud` for **read-only** operations is fine:
- `gcloud logging read ...` ✅
- `gcloud run services describe ...` ✅
- `gcloud scheduler jobs list ...` ✅

Only **mutations** must go through Pulumi.
