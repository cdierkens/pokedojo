# 004 — Ingest all online Standard decklists from play.limitlesstcg.com, unfiltered

**Date:** 2026-09-20 · **Status:** Accepted

## Decision

Crawl every completed Standard PTCG event on `play.limitlesstcg.com` daily, with no player-count or
organizer filter, and record provenance (`event_tier`, `organizer`, `player_count`, `tournament_url`)
on each `deck_list` row. Any weighting or filtering by event quality happens downstream in
transforms, never at ingestion.

## Why

Official events alone yield ~2 tournaments per quarter; Limitless's meta view over the same window
has ~7× the lists, almost all from online events. The platform only exposes a 4-week lookback, so a
list we skip today cannot be recovered later. Alternatives considered: a ≥32-player floor (cheaper,
but permanently drops small-community lists) and an organizer allowlist (cleanest signal, misses the
long tail that surfaces new archetypes first). Cost accepted: higher daily crawl volume against a
third-party site, throttled and bounded per run.
