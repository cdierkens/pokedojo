# Formal Data Ingestion Plan: PokeDojo Oracle & Auditor

This document defines the pipelines required to transform raw TCG data into the structured logic powering the Deck Health Auditor and the Deck List Oracle.

## Pipeline 1: The Card Registry (Metadata)
**Goal:** Build a comprehensive database of all Standard-legal cards.
- **Source:** [pokemontcg.io API](https://docs.pokemontcg.io/)
- **Strategy:** 
    - Fetch all sets with a Standard-legal regulation mark (current: F-on).
    - Store normalized card objects in the `cards` collection.
- **Key Fields:** `id` (set-number), `name`, `supertype`, `subtypes`, `rules`, `attacks`, `abilities`, `images`.

## Pipeline 2: Logic Taxonomy (Role Enrichment)
**Goal:** Tag cards with "Roles" derived from JustinBasil's theory.
- **Source:** Scraped JustinBasil guides (`apps/ingest/data/guide/*`) + LLM Inference.
- **Roles:**
    - `main_attacker`: High damage, central strategy.
    - `secondary_attacker`: Matchup-specific coverage.
    - `supporting_draw`: Constant draw power (e.g., Bibarel, Kirlia).
    - `setup_utility`: Search or burst draw (e.g., Mew ex, Lumineon V).
    - `pokemon_search`: Items/Supporters that find Pokémon.
    - `gusting`: Forcing switches (e.g., Boss's Orders).
    - `recovery`: Energy or Pokémon retrieval.
- **Process:** 
    - Extract "Staple" lists from JustinBasil's Appendix II.
    - Use an LLM agent to classify any new cards in the Registry by comparing their text against Justin's definitions.

## Pipeline 3: Meta Intelligence (Oracle Benchmarks)
**Goal:** Ingest real-world tournament performance data.
- **Source:** [Limitless TCG API](https://docs.limitlesstcg.com/) (Official Results) & [Limitless PTCG Live](https://play.limitlesstcg.com/) (Online Tournament Data).
- **Strategy:**
    - **Official Meta:** Use the Limitless API to fetch Top Standings for Regionals/Internationals. 
        - *Note:* Limitless often sources official lists via manual entry, community reports, or direct integration with event organizers (like RK9). Their API provides structured access to these verified lists.
    - **Live Meta:** Scrape/Fetch from `play.limitlesstcg.com` for high-volume, real-time data from online tournaments.
    - **Processing:** Decompose lists into structured card counts and calculate "Meta Benchmarks" per archetype.

## Database Strategy
While the project currently uses **Firestore**, we should evaluate if **AlloyDB (PostgreSQL)** is required for Pipeline 3. 
- Aggregating counts across thousands of meta lists is significantly more efficient and cheaper in a relational database than in a document store.
- **Recommendation:** Perform initial ingestion to Firestore for the Auditor MVP, but plan the AlloyDB migration for the Oracle launch.

## Implementation Steps
1. **Tooling:** Expand `apps/ingest` to include `registry-fetch` and `meta-fetch` commands.
2. **Registry Sync:** Initial run to populate the `cards` database.
3. **Role Seed:** Parse the JustinBasil "Staples" Markdown to apply initial role tags.
4. **Oracle Alpha:** Fetch the last 3 major tournaments from Limitless.
