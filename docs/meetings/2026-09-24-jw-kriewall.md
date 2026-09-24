# JW Kriewall — 30-Minute Demo & Collaboration Call

**Date:** 2026-09-24 · **Length:** 30 min · **Goal:** Build the relationship, show the engine, find out what *he* wants to build.

**Framing (commit this to memory):** You are not selling a website. You are a solutions engineer showing another solutions engineer the data + AI layer under competitive Pokémon TCG, then asking him what he'd build on top of it. The demo is credibility proof; his direction is the prize.

**Audience notes:** JW is a solutions engineer by day, so speak engine, not polish. Deck Audit and Deck Check are rough — do not lead with them. Card Search and Workshop are the polished proof, used only as corroboration.

---

## 1. Who You're Talking To

- **Co-host of Tag Team Pokémon TCG Podcast** — the longest continuously running Pokémon TCG podcast (running since 2019, ~322 episodes), with Riley Hulbert and Andrew Mahone. All three are regional champions.
- **Serious player.** Recent Worlds qualification arc (2026). Limitless: 3 Regional top cuts (2nd, T4), career ~$23K winnings, 248 Championship Points. **Just played Baltimore Regionals this past weekend (Sept 18–20, 2026): 201st of 3,122, 9–5–0, piloting Dragapult** — the most-played deck of the event (~30% of the field). Verified: `labs.limitlesstcg.com/0072/player/2455`.
- **Day job: solutions engineer.** He understands pipelines, schemas, LLM classification. This is who you can show the boring-hard part to.
- He put out the call on the podcast for developers to build tools — that's why this meeting exists. **He has an idea (or a pain) in mind. Your job in minutes 20–30 is to draw it out.**

---

## 2. The 30-Minute Agenda

| Time | Beat | What happens |
|------|------|--------------|
| 0–2 | **Frame** | Builder-to-builder. Engine, not website. |
| 2–5 | **The Oracle** | Diagram 1: 20 sources → BigQuery → LLM transformers → Firestore. |
| 5–9 | **POC 1 — Card classifier** | Browser facets, then `pnpm ops cards --eval-functions`. Strongest wow. |
| 9–13 | **POC 2 — VOD → structured game** | Pre-generated `ProReplayScenario` JSON → XState player. |
| 13–15 | **POC 3 — Transcript → VOD index** | `pnpm ops transcripts` + the stealth-browser story. |
| 15–18 | **POC 4 — Deck guide from data** | N's Zoroark profile. Flag prose generation as vision. |
| 18–20 | **Polished proof (compressible)** | 90s: Card Search + Workshop = data layer surfacing. Cut if over. |
| 20–30 | **His tools — the main event** | Full 10 minutes on what *he* wants to build. Script in §6. |

---

## 3. Mermaid Diagrams

Open this file on **GitHub** during the call — it renders mermaid natively. Fallback: paste the block into mermaid.live.

### Diagram 1 — The Oracle pipeline (0:02–0:05)

```mermaid
flowchart LR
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

**Line:** *"Everything is typed end-to-end with Effect Schema; the pipeline is idempotent work units over Cloud Tasks. The entire competitive game is structured — that's the moat."*

### Diagram 2 — VOD → structured game (0:09–0:13)

```mermaid
flowchart LR
    VOD["YouTube VOD"] --> TR["Transcript<br/>stealth browser / InnerTube"]
    TR --> E["Pass 1 · Extraction<br/>raw game events"]
    E --> A["Pass 2 · Annotation<br/>board state + decision points"]
    A --> P["Pass 3 · Pro Replay<br/>ProReplayScenario"]
    P --> SC[("Firestore · scenarios")]
    SC --> XP["XState ProReplayPlayer"]
```

**Line:** *"A tournament video becomes a playable, step-by-step game state."*

---

## 4. Per-Beat Demo Script

### 0:00–0:02 — Frame

Open with Baltimore — it's specific, current, and it names the deck he played:

> "First — 9–5 at Baltimore in a 3,000+ player field, piloting Dragapult. Nice run."

Then:

> "I've built the data + AI layer under competitive Pokémon TCG — cards, decklists, standings, archetypes, and tournament VODs, all structured, then turned into knowledge by LLM pipelines. The website's just one surface on it. Since you're a solutions engineer, let me show you the boring-but-hard part first — then I want to hear what you'd build on top of it."

### 0:02–0:05 — The Oracle

Show **Diagram 1**. Cover: ~20 sources → BigQuery → multi-pass LLM transformers → Firestore. Effect-TS, Cloud Tasks, idempotent units. *"That's the moat — nobody else has the game structured."*

### 0:05–0:09 — POC 1 · Card classifier

1. Browser → `https://pokedojo.pro/toolbelt/card-search`. Type **"gust cards in Standard"** → function facet chips appear (this is the classifier surfacing).
2. Terminal → the golden eval:
   ```bash
   pnpm ops cards --eval-functions
   ```
   *"Every card is classified by what it does — function × target × source × scope — not what it's named. The taxonomy is definitions-as-data, rendered into the classifier prompt, and this command runs the classifier against a golden eval set — the acceptance gate for any prompt change."*

**Honesty flag:** `card_functions` started from hand-seeded ground truth; LLM tags are incremental (a Cloud Scheduler indexer classifies + embeds new legal cards). Don't say "every card is LLM-classified" — say "the classifier exists and has a correctness gate."

### 0:09–0:13 — POC 2 · VOD → structured game

1. Show a **pre-generated** `replay.json` (run the pipeline once before the call — it calls Gemini and is slow):
   ```bash
   pnpm --filter @pokedojo/ingest dev transform <transcript.md> --output replay.json
   cat replay.json | jq '.scenarios[0]'
   ```
2. Point at the structure: `initialBoard`, `actions` with a `correctAction`, `sourceMatch`, `winnerSide`. *"This is a real match — Nicholas Moffitt's Dragapult vs Mega Lucario, LA Regionals Top 8, Turn 1 'sequence search before draw'."* (Fixture lives in `apps/ingest/src/transform/decision-trainer/__tests__/pass-pro-replay.test.ts`.)

**Tie-in:** *"Coincidentally, that's the deck you just played — Dragapult. I can feed your Baltimore games in and you'd be the one being trained."* This is your demo-to-him moment.
3. If a live scenario is in Firestore, open the XState `ProReplayPlayer`; otherwise say *"the web player renders this — one decision point at a time, you're the winner."*

**Line:** *"A video became a playable game. That's the difference between reading a guide and being in the position."*

### 0:13–0:15 — POC 3 · Transcript → VOD index

```bash
pnpm ops transcripts --help
pnpm ops transcripts --dry-run --limit 5
```

*"YouTube's InnerTube API blocks data-center IPs, so this runs a stealth headless browser from a residential IP to pull captions, idempotently, with sentinels. That's how we build a searchable index of every tournament VOD worth watching."*

### 0:15–0:18 — POC 4 · Deck guide from data

Open `docs/knowledge-base/archetypes.json` (the `zoroark_ex` entry, line 87):

```json
{
  "id": "zoroark_ex",
  "name": "N's Zoroark ex",
  "tier": 3,
  "archetype_type": "Copycat Toolbox",
  "engine": "Trade (Discard-to-Draw)",
  "logic_loop": "Set up multiple Zoroark -> Build 10-20 card hand via Trade -> Use Zoroark to copy optimal benched attacker.",
  "hard_dependency": "Bench Space (The 'Boardlock' risk).",
  "lose_conditions": ["Boardlocking", "Hand disruption (Stamp/Judge)", "Low prize-trade efficiency"],
  "tech_slots": ["Mega Lopunny (Uptrade)", "Yveltal (Check-step KO loop)"]
}
```

*"An archetype profiler crunches ~1000 tournament lists into core / signature / variable cards and variant breakdowns, plus community matchup win-rates. This is the data a deck guide is generated from."*

**Honesty flag:** the *profile data* is real; the *prose* guide generation (writing it out as an article) is the next step, not yet built. Say exactly that — a solutions engineer will ask.

### 0:18–0:20 — Polished proof (compressible)

90 seconds, only if on time: Card Search + Workshop (*"here's the data layer surfacing in a product"*). Never lead here.

---

## 5. Pre-Flight Checklist

- [ ] **Rehearse the 3 commands** locally until clean (no dead air, no errors on camera):
  - `pnpm ops cards --eval-functions`
  - `pnpm --filter @pokedojo/ingest dev transform <transcript.md> --output replay.json` — **run once beforehand** (LLM call, slow). Have `replay.json` ready.
  - `pnpm ops transcripts --dry-run --limit 5`
- [ ] **Queue browser tabs:** Card Search (query "gust cards in Standard"), Workshop, and this doc's **GitHub view** (mermaid renders there). Fallback: mermaid.live.
- [ ] **N's Zoroark profile** ready: `docs/knowledge-base/archetypes.json` (line 87).
- [ ] **ProReplayScenario fixture** reference ready: `apps/ingest/src/transform/decision-trainer/__tests__/pass-pro-replay.test.ts` (lines ~160–180).
- [ ] **Verify live routes** — deck-radar and dojo feature flags default `off` in code; confirm `/toolbelt/deck-audit` and `/dojo` actually load on prod before the call. (You're not leading with them, but a broken nav tab mid-demo is a bad look.)
- [ ] **30s of podcast recency** — check the latest Tag Team episode title the morning of the call. **Baltimore opener is locked** (verified: 201st / 9–5–0 / Dragapult, `labs.limitlesstcg.com/0072/player/2455`).

---

## 6. The 20–30 Block — His Tools (script this as hard as the demo)

**Goal:** he describes what he wants to build → you map it to the engine → you land one concrete next step.

**1 · Open (20:00–20:01)**
> "You put the call out on the pod looking for developers. What were you thinking of building?"

Then **shut up and listen.** Do not pitch, do not fill silence.

**2 · Probe (20:01–20:05)** — only as needed, in order:
- *"What's the most manual, painful thing in your own prep right now?"*
- *"What do players ask you for that doesn't exist?"*
- *"What would your audience actually pay for?"*

**3 · Reflect (20:05–20:08)** — map his answer onto what you have:
- Card data / card search → **"I ingest that."**
- Decklists / standings / archetypes → **"I ingest that."**
- VODs / transcripts → **"I've got the transcript + structured-game pipeline."**
- Match data / prep → **"I've got a Workshop for that."**
- Anything else → **"I can prototype that in a week — the data side is the hard part and it's done."**

**4 · Land (20:08–20:10)** — one concrete next step, not a wave:
> "Let me take the #1 thing you named and build you a working prototype this week. We set up a quick follow-up when it's ready."

---

## 7. Built vs. Vision (don't overclaim)

| Claim | Status |
|-------|--------|
| Card classifier + golden eval gate | **Built** (surfaces in Card Search) |
| VOD → structured `ProReplayScenario` | **Built** (pipeline + XState player; prod data thin — demo from fixture) |
| Transcript ingestion (stealth browser) | **Built** (CLI) |
| Archetype profiles from tournament lists | **Built** (data) |
| *Generated prose deck guide* (e.g. N's Zoroark article) | **Vision** — the data exists, the writing step doesn't |
| "Layout of VODs to watch" as a UI | **Vision** — transcript index is built, the browsing UI isn't |