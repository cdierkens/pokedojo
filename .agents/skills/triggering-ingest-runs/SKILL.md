---
name: triggering-ingest-runs
description: Use when you need to manually trigger a source run via the Cloud Run dispatch endpoint. Also use for backfilling, replaying, or re-running a source for a specific date range.
---

# Triggering Ingest Runs

## The Endpoint

```
POST /dispatch
Body: { "source": "<source-name>", "params": {} }
```

## Params (optional overrides)

Pass `params` to customize behavior per-source:

| Source | Supported params |
|--------|-----------------|
| `tcgdex` | `{ "force": true }` — ignore watermark, re-ingest all; `{ "setLimit": 5 }` — limit sets processed |
| `limitless-matchups` | `{ "archetypes": ["dragapult-dusknoir"] }` — scrape only these slugs; omit to auto-discover every archetype on the `/decks` index |
| All sources | `params` is passed through to discover/work phases. Most sources don't use it yet. |

**Note:** There is no generic `since` or date-range param. To "backfill" a source, you typically need to clear its watermark (set last completed run's watermark to an earlier state) and re-trigger. For `tcgdex`, use `force: true`.

## Trigger Remotely (production)

```bash
SERVICE_URL=$(gcloud run services describe pokedojo-ingest --region=us-central1 --project=pokemon-496719 --format='value(status.url)')
TOKEN=$(gcloud auth print-identity-token)

curl -X POST "$SERVICE_URL/dispatch" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"source": "pokebeach-articles"}'
```

## Trigger Locally

Start the server first:
```bash
cd apps/ingest && pnpm dev
```

Then:
```bash
curl -X POST http://localhost:8080/dispatch \
  -H "Content-Type: application/json" \
  -d '{"source": "pokebeach-articles"}'
```

## Available Sources

- `limitless-decklists`
- `limitless-meta`
- `limitless-matchups`
- `limitless-tournaments`
- `pokebeach-articles`
- `pokemon-news`
- `pokemon-rules`
- `pokemoncard-articles`
- `reddit-posts`
- `tcgdex`
- `twitter`
- `youtube-community`
- `youtube-vods`

## After Triggering

1. Check logs: `reading-cloud-logs` skill
2. Check run status: `reading-firestore-data` skill
3. Verify data landed: `querying-bigquery` skill

## Rules

- Production triggers require authenticated identity token
- Local triggers use the local dispatcher (synchronous, no Cloud Tasks)
- If a source is already running, the mutex will reject the dispatch
