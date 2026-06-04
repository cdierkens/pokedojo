# ADR 004: Source→BigQuery→Transform→Firestore Pipeline

We chose a two-stage ingest architecture: Sources write raw data to BigQuery,
then separate Transformer pipelines normalize BQ data into app-facing Firestore
collections. The web app never calls external APIs directly.

The alternative was direct Source→Firestore (simpler, fewer moving parts). We
rejected it because: (1) BQ preserves raw source data for re-processing without
re-fetching, (2) normalization logic can evolve independently of ingestion,
(3) multiple transformers can read the same BQ data for different purposes
(cards, standings, scenarios), and (4) BQ acts as an audit trail.

Trade-off: more infrastructure complexity and higher latency for data freshness.
Acceptable because card/set data changes infrequently (new sets every ~3 months).
