# Site Analytics — Technical Spec

**Date:** 2026-06-02
**Status:** Draft
**Goal:** Pre-launch traffic insights with zero client-side JS, fully GCP-native, Pulumi-provisioned.

---

## Overview

Two complementary systems, both provisioned via Pulumi:

1. **Cloud Monitoring Dashboard** — Real-time operational metrics (request count, latency, errors)
2. **Cloud Logging → BigQuery Sink** — Rich queryable log data (top pages, referrers, devices, geographic data)

### Design Principles

- **Zero client-side JavaScript** — no tracking scripts, no cookies, no consent banners
- **GCP-native** — leverages infrastructure already in place (Cloud Run request logs)
- **Pulumi-provisioned** — entire infra is IaC, reproducible
- **Privacy-first** — IP addresses are hashed or truncated in queries, never stored as PII
- **Cost-effective** — stays within GCP free tier at pre-launch traffic levels

---

## Component 1: Cloud Monitoring Dashboard

### What It Shows

| Widget | Metric | Type |
|--------|--------|------|
| Request Rate | `run.googleapis.com/request_count` | XY Line Chart |
| Latency p50/p95/p99 | `run.googleapis.com/request_latencies` | XY Line Chart |
| Error Rate (4xx/5xx) | `run.googleapis.com/request_count` filtered by response_code_class | Scorecard + Line |
| Instance Count | `run.googleapis.com/container/instance_count` | Scorecard |

### Pulumi Resource

```typescript
new gcp.monitoring.Dashboard("pokedojo-web-analytics", {
    dashboardJson: JSON.stringify({ /* see implementation */ })
});
```

### Scope

- Separate dashboard per environment (prod only initially)
- Auto-refreshes (Cloud Monitoring default: 1-minute granularity)

---

## Component 2: BigQuery Log Sink

### Architecture

```
Cloud Run (request logs)
    → Cloud Logging
        → Log Sink (filter: resource.type = "cloud_run_revision")
            → BigQuery Dataset (pokedojo_analytics)
                → Tables: auto-created per log type, partitioned by day
```

### Pulumi Resources

| Resource | Type | Purpose |
|----------|------|---------|
| `pokedojo-analytics` | `gcp.bigquery.Dataset` | Houses all log tables |
| `web-traffic-sink` | `gcp.logging.ProjectSink` | Routes Cloud Run request logs to BQ |
| IAM binding | `gcp.bigquery.DatasetIamMember` | Grants sink writer identity `roles/bigquery.dataEditor` |

### Dataset Configuration

- **Location:** `us-central1` (same as Cloud Run)
- **Table expiration:** 90 days (auto-deletes old partitions)
- **Partitioning:** Automatic by ingestion time (Cloud Logging default)

### Log Sink Filter

```
resource.type = "cloud_run_revision"
AND resource.labels.service_name = ONE_OF("pokedojo-web-prod", "pokedojo-web-dev")
AND httpRequest.requestUrl != ""
```

Both environments are sunk to the same dataset. Queries filter by `resource.labels.service_name` to separate dev from prod. This enables testing the analytics pipeline against dev traffic before launch.

### Available Fields in BigQuery

From `httpRequest` (auto-populated by Cloud Run):

| Field | Analytics Use |
|-------|-------------|
| `httpRequest.requestUrl` | Page views, top pages |
| `httpRequest.status` | Error rates, broken links |
| `httpRequest.latency` | Performance monitoring |
| `httpRequest.userAgent` | Device/browser breakdown |
| `httpRequest.referer` | Traffic sources |
| `httpRequest.remoteIp` | Geographic analysis (via GeoIP) |
| `httpRequest.requestMethod` | GET vs POST breakdown |
| `httpRequest.responseSize` | Bandwidth analysis |
| `timestamp` | Time series, daily/hourly trends |

### Example Queries

**Top 10 Pages (last 7 days):**
```sql
SELECT
  httpRequest.requestUrl AS page,
  COUNT(*) AS views
FROM `pokemon-496719.pokedojo_analytics.run_googleapis_com_requests_*`
WHERE
  _TABLE_SUFFIX >= FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE(), INTERVAL 7 DAY))
  AND httpRequest.status = 200
  AND httpRequest.requestMethod = 'GET'
  AND NOT REGEXP_CONTAINS(httpRequest.userAgent, r'(?i)bot|crawl|spider')
GROUP BY page
ORDER BY views DESC
LIMIT 10;
```

**Daily Unique Visitors (by hashed IP):**
```sql
SELECT
  DATE(timestamp) AS day,
  COUNT(DISTINCT FARM_FINGERPRINT(httpRequest.remoteIp)) AS unique_visitors
FROM `pokemon-496719.pokedojo_analytics.run_googleapis_com_requests_*`
WHERE
  _TABLE_SUFFIX >= FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE(), INTERVAL 30 DAY))
  AND httpRequest.status = 200
GROUP BY day
ORDER BY day DESC;
```

**Top Referrers:**
```sql
SELECT
  NET.HOST(httpRequest.referer) AS referrer,
  COUNT(*) AS visits
FROM `pokemon-496719.pokedojo_analytics.run_googleapis_com_requests_*`
WHERE
  httpRequest.referer IS NOT NULL
  AND httpRequest.referer != ''
  AND NOT STARTS_WITH(httpRequest.referer, 'https://pokedojo')
GROUP BY referrer
ORDER BY visits DESC
LIMIT 20;
```

---

## File Structure

```
infra/
├── analytics.ts        # New file: BigQuery dataset, log sink, monitoring dashboard
├── index.ts            # Updated: imports createAnalytics()
```

---

## Future Enhancements (Not In Scope)

- [ ] Looker Studio dashboard (manual, connects to BigQuery)
- [ ] Scheduled queries for materialized daily aggregates
- [ ] Client-side lightweight tracker (Plausible/Umami) for engagement depth
- [ ] Custom events (scenario completions, waitlist signups)
- [ ] GeoIP enrichment via BigQuery UDF

---

## Cost Estimate (Pre-Launch)

| Resource | Free Tier | Expected Usage |
|----------|-----------|----------------|
| BigQuery Storage | 10 GB/mo | ~3 MB/mo at 1K req/day |
| BigQuery Queries | 1 TB/mo | <1 GB/mo for manual queries |
| Cloud Logging | 50 GB/mo | Already included (no new cost) |
| Cloud Monitoring | 500M API calls | Dashboard well within limits |

**Total incremental cost: $0** at pre-launch traffic levels.

---

## Acceptance Criteria

1. `pulumi up` provisions BigQuery dataset, log sink, and monitoring dashboard
2. Cloud Run production request logs appear in BigQuery within ~2 minutes
3. Monitoring dashboard shows real-time request count and latency for prod service
4. BigQuery tables auto-expire after 90 days
5. No client-side JavaScript added to the web app
