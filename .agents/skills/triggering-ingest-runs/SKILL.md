---
name: triggering-ingest-runs
description: Use when you need to manually trigger a source run via the Cloud Run dispatch endpoint.
---

# Triggering Ingest Runs

## The Endpoint

```
POST /dispatch
Body: { "source": "<source-name>" }
```

## Trigger Remotely (production)

```bash
SERVICE_URL=$(gcloud run services describe pokedojo-ingest --region=us-east4 --project=pokemon-496719 --format='value(status.url)')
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
