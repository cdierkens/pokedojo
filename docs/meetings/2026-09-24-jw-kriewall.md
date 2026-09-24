# JW Kriewall — 30 min · 2026-09-24

> **One line:** "Data + AI layer under competitive Pokémon TCG — the website is one surface on it. What would you build on top?"
> **He's a solutions engineer → talk engine, not polish.** Deck Check/Audit are rough — don't lead with them.
>
> **Screen-share this:** open `docs/meetings/jw-kriewall-deck.html` in a browser (double-click it). Arrow keys / dots to navigate, double-click toggles the timer. This file is the reference notes.

**Timer:** 0–2 Frame · 2–5 Oracle · 5–9 Classifier · 9–13 VOD→Game · 13–15 Transcripts · 15–18 Deck Guide · 18–20 Proof · **20–30 HIS tools**

---

## 0–2 · Open

- Baltimore opener → [labs.limitlesstcg.com/0072/player/2455](https://labs.limitlesstcg.com/0072/player/2455)
  > *"9–5 at Baltimore in a 3,000+ player field, piloting Dragapult — nice run."*
- One-line pitch (above). Then: *"show you the hard part, then I want to hear what you'd build."*

---

## 2–5 · The Oracle

```mermaid
flowchart TB
    subgraph SRC["Sources (~20)"]
        S1["Limitless<br/>tournaments · decklists · matchups"]
        S2["TCGdex<br/>cards · sets"]
        S3["YouTube<br/>VODs + transcripts"]
        S4["PokéBeach · PokéGym · Reddit · RSS"]
    end
    SRC -->|raw_items| BQ[("BigQuery<br/>raw warehouse")]
    BQ --> T1["card-normalizer"]
    BQ --> T2["standings-normalizer"]
    BQ --> T3["archetype-profiler"]
    BQ --> T4["decision-trainer"]
    BQ --> T5["matchup-baseline"]
    T1 --> FS[("Firestore<br/>read models")]
    T2 --> FS
    T3 --> FS
    T4 --> FS
    T5 --> FS
    FS --> WEB["apps/web<br/>(React Router SSR)"]
```

- 20 sources → BigQuery → multi-pass LLM transformers → Firestore
- Effect-TS, Cloud Tasks, idempotent units
- **"The entire competitive game is structured — that's the moat."**

---

## 5–9 · POC 1 — Card classifier

- Live: [pokedojo.pro/toolbelt/card-search](https://pokedojo.pro/toolbelt/card-search) → type *"gust cards in Standard"*
- Terminal: `pnpm ops cards --eval-functions` (golden eval — acceptance gate for prompt changes)
- Taxonomy = definitions-as-data → [taxonomy.ts](https://github.com/cdierkens/pokedojo/blob/main/packages/logic/src/card-function/taxonomy.ts)
- **Cards classified by function × target × source × scope, not name**
- ⚠️ Don't say "every card is LLM-classified" — seed + incremental indexer

---

## 9–13 · POC 2 — VOD → structured game

```mermaid
flowchart TB
    VOD["YouTube VOD"] --> TR["Transcript<br/>stealth browser / InnerTube"]
    TR --> E["Pass 1 · Extraction<br/>raw game events"]
    E --> A["Pass 2 · Annotation<br/>board state + decision points"]
    A --> P["Pass 3 · Pro Replay<br/>ProReplayScenario"]
    P --> SC[("Firestore · scenarios")]
    SC --> XP["XState ProReplayPlayer"]
```

- Pre-run once (Gemini = slow): `pnpm --filter @pokedojo/ingest dev transform <transcript.md> --output replay.json`
- Show `replay.json` → `initialBoard` / `actions` / `sourceMatch` / `winnerSide`
- Fixture (Dragapult game): [pass-pro-replay.test.ts#L160](https://github.com/cdierkens/pokedojo/blob/main/apps/ingest/src/transform/decision-trainer/__tests__/pass-pro-replay.test.ts#L160)
- **Tie-in:** *"That's the deck you just played. I can feed your Baltimore games in."*
- *"A video became a playable game — the difference between reading a guide and being in the position."*

---

## 13–15 · POC 3 — Transcript → VOD index

- `pnpm ops transcripts --dry-run --limit 5`
- YouTube InnerTube blocks datacenter IPs → stealth headless browser from residential IP
- Idempotent backfill with sentinels → searchable index of every VOD worth watching

---

## 15–18 · POC 4 — Deck guide from data

- [archetypes.json#L87](https://github.com/cdierkens/pokedojo/blob/main/docs/knowledge-base/archetypes.json#L87) — N's Zoroark ex (tier, engine, logic loop, tech slots)
- archetype-profiler: ~1000 tournament lists → core / signature / variable cards + variants
- *"This is the data a deck guide is generated from."*
- ⚠️ Profile data is real — prose generation is the next step (vision)

---

## 18–20 · Proof (compressible)

- [Card Search](https://pokedojo.pro/toolbelt/card-search) · [Workshop](https://pokedojo.pro/toolbelt/workshop) — *"data layer surfacing in a product"*

---

## 20–30 · HIS tools — the main event

1. *"You put the call out for developers — what were you thinking of building?"* → **listen**
2. *"Most manual, painful thing in your prep?"*
3. *"What do players ask for that doesn't exist?"*
4. *"What would your audience pay for?"*
5. Map to engine → *"I ingest that"* / *"I can prototype that in a week — the data's done."*
6. Land → *"Let me build you a working prototype of the #1 thing you named. Follow-up when it's ready."*

---

## Pre-flight

- [ ] Rehearse the 3 commands (eval-functions, transform, transcripts) — pre-run the Gemini one
- [ ] Baltimore opener verified — [labs.limitlesstcg.com/0072/player/2455](https://labs.limitlesstcg.com/0072/player/2455)
- [ ] Confirm `/toolbelt/deck-audit` + `/dojo` load in prod (flags default off)
- [ ] This file on GitHub → mermaid renders. Fallback: mermaid.live