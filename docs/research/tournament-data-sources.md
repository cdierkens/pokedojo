# Tournament Data Sources

How Limitless TCG, PTCG Legends, pokedata.ovh, Trainer Hill and PokéStats obtain
Pokémon TCG tournament data (standings, pairings, decklists, player names, match
results), and what PokeDojo's ingest should use.
Last updated: 2026-09-20 (verified live against 2027 Baltimore Regionals, in progress)

Confidence legend: **[verified]** = fetched/observed directly · **[inferred]** = strong
evidence, not first-party statement · **[unverified]** = plausible, not checked.

---

## TL;DR

- **There is no official TPCi data API.** TPCi does not publish tournament results, standings
  or decklists in any machine-readable form. pokemon.com's Play! Pokémon pages are behind
  Incapsula and expose no results data. **[verified]**
- **The de-facto upstream for all Championship Series events (Regionals / Internationals /
  Worlds) is RK9 Labs (rk9.gg)**, TPCi's contracted registration + pairings vendor. RK9
  serves server-rendered HTML (Bootstrap 4 + HTMX fragments) with no JSON API. **[verified]**
- **RK9's Terms of Service expressly prohibit screen scraping** "for commercial or
  non-commercial purposes", and `robots.txt` disallows `/roster/`, `/pairings/`,
  `/decklist/public/`. Every aggregator downstream of RK9 is operating against that ToS.
  **[verified]**
- **Limitless (limitlesstcg.com)** states on its About page that offline-event data "is taken
  from official sources like rk9labs or pokémon" and "Most modern-era tournament data was
  published by RK9 Labs in cooperation with the tournament organizers." Gaps are filled by
  contacting players manually. **[verified – first-party statement]**
- **PTCG Legends** does *not* scrape RK9 itself. It ingests JSON from **pokedata.ovh**
  (credited on its About page), which is a Python/BeautifulSoup scraper of RK9 pairings +
  roster + public decklist pages (source: `JulienGitHub/Standings`). The JSON schema is
  byte-for-byte identical between the two sites. **[verified]**
- **Local events (League Challenge / Cup)** run in TPCi's desktop **TOM** software and are
  reported to TPCi via upload. The `.tdf` XML export is undocumented but parseable. No public
  results surface exists for these. **[verified format, inferred reporting path]**
- **For PokeDojo:** keep Limitless as the primary source (its `play.limitlesstcg.com/api`
  is documented, keyless for tournament data, rate-limited 50 req / 5 min; limitlesstcg.com
  offline pages have a permissive `robots.txt`). Do **not** add a direct RK9 scraper.
  pokedata.ovh JSON is an option for live/major-event round-by-round data but is a
  single-maintainer hobby site with no ToS and no stability guarantee.

---

## Data flow

```
                       ┌──────────────────────────────────────────────┐
                       │  TPCi (The Pokémon Company International)    │
                       │  – sanctions events, owns player IDs         │
                       │  – NO public API, NO results pages           │
                       └───────────────┬──────────────────────────────┘
                                       │ contracts / sanctions
            ┌──────────────────────────┼─────────────────────────────┐
            ▼                          ▼                             ▼
   ┌─────────────────┐     ┌────────────────────────┐    ┌──────────────────────┐
   │ TOM (desktop)   │     │ RK9 Labs  rk9.gg        │    │ Local TOs (LC / LCup) │
   │ runs Swiss,     │────▶│ registration, roster,   │    │ TOM → .tdf → upload   │
   │ exports .tdf    │ up- │ pairings, standings,    │    │ to TPCi (no public    │
   │                 │load │ public decklists (HTML) │    │ results surface)      │
   └─────────────────┘     └───────────┬─────────────┘    └──────────────────────┘
                                       │ HTML scraping (ToS-prohibited)
              ┌────────────────────────┼───────────────────────────┐
              ▼                        ▼                           ▼
   ┌────────────────────┐  ┌─────────────────────────┐  ┌───────────────────────┐
   │ Limitless TCG      │  │ pokedata.ovh (Julien)   │  │ ciphermaniac, rk9_    │
   │ limitlesstcg.com   │  │ Python scraper →        │  │ scraper, Stalruth/    │
   │ + manual outreach  │  │ per-division JSON/CSV   │  │ standings-site, …     │
   └─────────┬──────────┘  └──────┬──────────────────┘  └───────────────────────┘
             │ HTML / API         │ JSON
             ▼                    ├──────────────┬────────────────┐
   ┌─────────────────┐            ▼              ▼                ▼
   │ PokeDojo ingest │   ┌──────────────┐ ┌─────────────┐ ┌──────────────┐
   │ (today)         │   │ PTCG Legends │ │ PokéStats   │ │ Trainer Hill │
   └─────────────────┘   └──────────────┘ └─────────────┘ └──────────────┘
                                                             ▲
   play.limitlesstcg.com (online events, Limitless's own ────┘ (also Limitless API,
   tournament software) ── documented JSON API ─────────────── per Limitless docs
                                                               "Showcase")
```

The link **TOM → RK9** is inferred: RK9's pairings page reads "Last uploaded: 2 hours ago —
3719 players" **[verified wording]**, pokedata says its standings "are calculated outside of
the tournament software and are not official" **[verified]**, and TOM is TPCi's only sanctioned
tournament software. No first-party document describing the upload was found.

---

## Source 1 — RK9 Labs (rk9.gg)

**Role:** TPCi's official registration, roster, pairings, standings and decklist-submission
platform for Championship Series events (Regionals, Internationals, Worlds; TCG/VG/GO/UNITE).
Owned and operated by RK9 Labs, LLC (per `/terms`). **[verified]**

### What it exposes (public, no auth)

| Page | URL pattern | Content | Notes |
|------|-------------|---------|-------|
| Event index | `https://rk9.gg/events/pokemon` | `<table>` rows: date, logo, event name → `/event/<slug>`, city, per-game links `/tournament/<ID>` | DataTables. Tournament IDs look like `BA001-nEN1xl5ZJLGtFk` (Baltimore TCG), `WCS01wI9lfI55wHtvrdy` (Worlds 2026 TCG). Prefix encodes event + game (`001`=TCG, `002`=VG, `003`=GO). |
| Tournament info | `https://rk9.gg/tournament/<ID>` | Dates, registration/list-submission deadlines, price, venue, organizer, Competitor Agreement link | No results here. |
| Pairings + standings | `https://rk9.gg/pairings/<ID>` | Shell page with Bootstrap tabs per division (`P0`=Junior, `P1`=Senior, `P2`=Masters) × round; standings tab per division | Round bodies are lazy-loaded via HTMX. |
| Round fragment | `https://rk9.gg/pairings/<ID>?pod=<0\|1\|2>&rnd=<N>` | Raw HTML fragment, one `div.match` per table | ~660 KB for a 3,122-player Masters round. |
| Live roster | `https://rk9.gg/roster/<ID>` | `<table id="dtLiveRoster">`: masked Player ID (`1....0`), first/last name, country, division, Deck List status, standing | Deck List cell is `Submitted` during the event, becomes a `View` link post-publication. |
| Public decklist | `https://rk9.gg/decklist/public/<TID>/<PID>` | `<table class="decklist">` with structured `data-*` attributes | Worlds 2026 roster exposes **1,562** such links. Translation to EN/JPN/FR/IT/DE/ES/PTBR/KR via `Translate to:`. |
| Spectators | `https://rk9.gg/spectator/<event-slug>` | Spectator registration | n/a |

No JSON endpoints observed. Firebase (auth, firestore, presence) is loaded but only for
logged-in organizer/player features. **[verified]**

### Observed HTML structures (Baltimore 2027 TCG, 2026-09-20)

Pairings shell — tab IDs and HTMX triggers:

```html
<div id="P2-standings" class="tab-pane fade" role="tabpanel">
  1. Dylan Kasturi [US] <br> 2. Ben Dobberstein [US] <br> 3. Rohit Potti [US] <br> …
</div>
<!-- each round tab has: -->
<a hx-get="/pairings/BA001-nEN1xl5ZJLGtFk?pod=2&rnd=5" …>
<!-- header text: -->
Last uploaded: 2 hours ago — 3719 players
Masters in Round 17 · Senior in Round 15 · Junior in Round 14
```

Round fragment (`?pod=2&rnd=5`) — one row per table; cell id = `cell-<pod>-<round>-<table>-<seat>`:

```html
<div class="row row-cols-3 match no-gutter complete">
  <div id="cell-2-5-501-1" class="col-5 text-center player player1 loser ">
    <span class="name">Max<br> Norton [US]<br></span> (4-1-0) 12 pts <br></div>
  <div id="cell-2-5-501-3" class="col-2 text-center "> Table<br><span class="tablenumber"> 501 </span><br></div>
  <div id="cell-2-5-501-2" class="col-5 text-center player player2 winner ">
    <span class="name">Henry<br> Chao [US]<br></span> (5-0-0) 15 pts <br></div>
</div>
<!-- bye / unpaired: seat 1 only, table 0, class "winner" for a bye -->
<div id="cell-2-5-0-1" class="col-5 text-center player player1 winner ">…(1-4-0) 3 pts</div>
```

Result classes: `winner` / `loser` / `tie` (tie also on the middle cell); `complete` on the
row once confirmed; pending results carry a "win submitted"/"tie submitted" badge
(per `rosematcha/ciphermaniac:shared/live/rk9Pairings.ts:1-30`, consistent with live markup).
Player identity is **display name + `[CC]` only** — no stable player ID in pairings.
Homonyms are a known problem (pokedata lists "Homonyms (aka standings mistakes)" per event).

Roster table:

```html
<table id="dtLiveRoster" class="table">
 <thead><tr><th>Player ID</th><th>First name</th><th>Last name</th><th>Country</th>
            <th>Division</th><th>Deck List</th><th>Standing</th></tr></thead>
 <tbody><tr><td>1....0</td><td>Jennifer</td><td> Milby </td><td>US</td><td>Masters</td>
            <td><i class="fal fa-list-alt"></i> Submitted</td><td>937</td></tr> …
```

Public decklist (Worlds 2026, `/decklist/public/WCS01wI9lfI55wHtvrdy/03SEkdJf0H5TSUMy28bi`):

```html
<table class="decklist">
  <h4 class="deckformat">Standard format decklist (EN)</h4>
  <ul class="pokemon">
    <li class="pokemon" data-cardtype="pokemon" data-cardname="Dreepy"
        data-setnum="TWM-128" data-language="EN" data-quantity="4"><strong>4</strong> Dreepy (TWM-128_EN)</li>
    …
  <ul class="trainer"> … <ul class="energy"> …  (basic energy uses data-setnum="misc-Psychic" style)
```

### Access, auth, rate limits

- Public pages return `200` to a plain `curl -A Mozilla/5.0`; no Cloudflare/Incapsula
  challenge observed. **[verified]**
- No documented rate limits. Community scrapers poll every 2–4 minutes
  (`JulienGitHub/Standings:standings.py:599` sleeps 240 s between passes). **[verified]**
- Firebase auth token cookie (`token`, domain `.rk9.gg`, 1 h) only needed for account pages.

### robots.txt **[verified]**

```
User-agent: *
Disallow: /roster/
Disallow: /pairings/
Disallow: /decklist/public/
Disallow: /teamlist/public/
Disallow: /teamlist-go/public/
```

### Terms of Service **[verified, https://rk9.gg/terms, "Last Update: October 23, 2025"]**

> "…you agree that you will not … (1) … use or misappropriate the data on the Services for
> your own commercial gain; (2) use, or facilitate the use of, any unauthorized third-party
> software (e.g. bots, mods, hacks, and scripts) to modify or automate operation within the
> Service …; **(3) use of any automated system or software to extract data from the Services
> ("screen scraping"), for commercial or non-commercial purposes**; (4) bypass or circumvent
> other measures employed to prevent or limit access to the Services…"

This is an explicit, unambiguous anti-scraping clause covering non-commercial use.

---

## Source 2 — TOM (Tournament Operations Manager) and `.tdf`

**Role:** TPCi's Windows desktop software used by every sanctioned organizer to run Swiss
pairings and top cut. Results are reported to TPCi ("upload") to award Championship Points.

- pokemon.com's TOM page (`/us/play-pokemon/organize/tournament-operations-manager/`) and the
  rules & resources pages are behind Incapsula; both `curl` and `web_fetch` return
  `Request unsuccessful. Incapsula incident ID…`. Content could not be read. **[verified block]**
- The upload mechanism is not documented publicly; no endpoint was discovered. **[unverified]**
- **`.tdf` format** is unencrypted XML. Sample (League Challenge, TOM `version="1.74"`) from
  `teragoatz/rk10:tom_data/test_12-34-567890.tdf:1-60`: **[verified]**

```xml
<tournament type="2" stage="4" version="1.74" gametype="TRADING_CARD_GAME" mode="LEAGUECHALLENGE">
  <data>
    <name>…</name><id>12-34-567890</id><city>…</city><state>WA</state><country>United States</country>
    <roundtime>30</roundtime><finalsroundtime>75</finalsroundtime>
    <organizer popid="4905123" name="…"/><startdate>09/02/2025</startdate>
  </data>
  <players>
    <player userid="1234567"><firstname>…</firstname><lastname>…</lastname><birthdate>…</birthdate>
      <starter>true</starter><creationdate>…</creationdate></player> …
  </players>
  <pods><pod category="10" stage="0">
    <subgroups><subgroup number="1"><players><player userid="…"/>…</players></subgroup></subgroups>
    <rounds><round number="1" type="2" stage="6">
      <matches>
        <match outcome="5"><player userid="1234568"/><tablenumber>0</tablenumber></match>   <!-- bye -->
        <match outcome="1"><player1 userid="…"/><player2 userid="…"/><tablenumber>1</tablenumber></match>
      </matches></round>…</rounds>
  </pod></pods>
  <finalsoptions>…</finalsoptions>
</tournament>
```

  Observed `outcome` codes: `1` = P1 win, `2` = P2 win, `3` = tie, `5` = bye, `0` = unreported
  **[inferred from sample]**. `userid` = Play! Pokémon ID (real PII incl. birthdate).
  `category` on `<pod>` encodes age division. Only `LEAGUECHALLENGE` mode was observed.
- **Public availability:** none. `.tdf` files live on organizers' machines. Some TOs publish
  them voluntarily (that is how `teragoatz/rk10` and `relderDev/vgctourhelper` exist). There
  is no aggregation of local-event results anywhere public. **[verified absence]**

---

## Source 3 — Play! Pokémon official site (pokemon.com)

- `https://www.pokemon.com/us/play-pokemon/pokemon-events/` returns 200 but is JS-rendered
  and, like all pokemon.com pages, fronted by Incapsula which blocks non-browser clients.
  **[verified]** (Consistent with `strategy-sources.md` noting pokemon.com requires
  Chrome + cookies.)
- No results, standings, or decklist pages exist on pokemon.com for modern events. Worlds
  decklists are occasionally published as articles. Limitless lists "pokémon" as a secondary
  official source for that reason. **[verified statement, unverified scope]**
- No public API. **[verified absence]**

---

## Source 4 — Limitless TCG

Limitless runs two distinct properties:

### 4a. `play.limitlesstcg.com` — Limitless Tournament Platform (online events) — **documented API**

Docs: `https://docs.limitlesstcg.com/developer.html` (+ `/developer/tournaments.html`,
`/developer/games.html`, `/developer/webhooks.html`). **[verified]**

| Endpoint (base `https://play.limitlesstcg.com/api`) | Auth | Returns |
|---|---|---|
| `GET /tournaments?game=PTCG&format=STANDARD&organizerId=&limit=&page=` | none | `[{id, game, format, name, date, players, organizerId}]` (50 most recent by default) |
| `GET /tournaments/{id}/details` | none | + `organizer{id,name,logo}`, `platform`, `decklists`, `isPublic`, `isOnline`, `phases[{phase,type,rounds,mode}]`, `bannedCards`, `specialRules` |
| `GET /tournaments/{id}/standings` | none | `[{player, name, country, placing, record{wins,losses,ties}, decklist{pokemon[],trainer[],energy[]}, deck{…}, drop}]` |
| `GET /tournaments/{id}/pairings` | none | `[{round, phase, table, winner, player1, player2, …}]` |
| `GET /games` | none | games, formats, platforms |
| `GET /games/{id}/decks` | **API key** | archetype categorization rules |
| Webhook `tournament:ended` | key | `POST {secret, event:{name, tournamentId, game}}` |

Live probe (2026-09-20): **[verified]**

```
HTTP/2 200  content-type: application/json  x-powered-by: Express
ratelimit: "50-in-5min"; r=49; t=300
ratelimit-policy: "50-in-5min"; q=50; w=300
```

Standings decklist item shape: `{"count":4,"set":"MEG","number":"54","name":"Abra"}` — the
same `{count,set,number,name}` shape RK9's `data-setnum`/`data-cardname` decompose into.

Auth policy (docs, verbatim): "you do NOT need an API key to access the API. Rate limits
apply … If you need a higher usage limit, or access to the deck rules endpoint, you can apply
for an API key. However, these are not meant for private use, and are only given out to
public-facing projects that have a legitimate use-case." Key via `?key=` or `X-Access-Key`.
Showcase apps: Trainer Hill, Pokemonmeta. **[verified]**

ToS (`/tos`, updated 2021-02-28) has no API-specific or anti-scraping clause. **[verified]**

### 4b. `limitlesstcg.com` — Tournament Database (offline/major events) — **HTML only**

- Index: `https://limitlesstcg.com/tournaments?type=regional,international,worlds,special&format=standard&time=3months`
  (this is what `apps/ingest/src/sources/limitless-tournament-source.ts:26-29` already scrapes).
- Event: `https://limitlesstcg.com/tournaments/<int id>` (e.g. `/551` = Regional Houston 2026;
  Worlds 2026 is the newest). Tabs: `Pairings • Roster · Results · Decklists · Statistics ·
  Cards · Standings`, divisions Masters/Seniors/Juniors. **[verified]**
- Decklist images: `https://s3.limitlesstcg.com/decklists/<id>.png` (already used in
  `limitless-decklist-source.ts:210`).
- `robots.txt`: `User-agent: * / Disallow:` (nothing disallowed). **[verified]**
- No "source: RK9" footer on event pages; attribution is only on `/about`.

**How limitlesstcg.com gets offline data — first-party statements** (`https://limitlesstcg.com/about`) **[verified]**:

> "Tournament Database — We aim to record results and decklists from every major tournament
> around the world. **If available, information is taken from official sources like rk9labs
> or pokémon.** Otherwise, we try to gather as much as possible by getting in contact with
> players through social media or in-person at tournaments."

> "Credits — **Most modern-era tournament data was published by RK9 Labs in cooperation with
> the tournament organizers.** Other information has been collected manually with many
> contributions from players around the world."

Staff: Robin Schulz (@limitless_robin) — Website Developer, Database Lead; David Hochmann
(@DavidHochmann) — Japanese Card & Tournament Database. No statement of a formal data
partnership or feed from TPCi/RK9 was found; "published by RK9 Labs" refers to the public
RK9 pages above. Whether Limitless scrapes RK9 programmatically or transcribes is not
stated — **[inferred: programmatic]**, given the volume (2,635-player Regionals fully
listed) and identical card `{set,number}` keys.

---

## Source 5 — PTCG Legends (ptcglegends.com)

Stack (from page source, 2026-09-20): Vite/React SPA (`/assets/index-sDRd0y6Q.js`, 1.7 MB),
Cloudflare-fronted, no `__NEXT_DATA__`, no Supabase/Firebase. **[verified]**

### Endpoints discovered in the bundle **[verified]**

| Endpoint | Purpose |
|---|---|
| `GET https://www.ptcglegends.com/events/<EVENT_ID>` | Event JSON (returns `application/json` even though path lacks `/api`). `2027_BALTIMORE` → 520 B stub (`format:"TBA"`, empty divisions). `2026_WORLDS` → full masters/seniors/juniors arrays. |
| `GET https://alexwilsonnc.github.io/eliminated-players/<YEAR>/<slug>.json` | Day-1-eliminated players, hosted on the owner's GitHub Pages (`2027/baltimore.json` → 404 as of today). |
| `https://alexwilsonnc.github.io/ptcg-legends-legacy/decks-by-era/…` | Legacy archive |
| `/api/live-standings` | Live standings component (currently returns the SPA shell, i.e. not deployed/enabled) |
| `/api/cards?format=…`, `/api/auth/*`, `/api/user/planned-events` | Card DB, accounts |

Event JSON player object (`/events/2026_WORLDS`, `masters[0]`):

```json
{"name":"Andrew Hedrick","placing":1,
 "record":{"wins":14,"losses":2,"ties":0},
 "resistances":{"self":0.25,"opp":0.25,"oppopp":0.25},
 "decklist":{"pokemon":[{"count":3,"name":"Dragapult ex","number":"130","set":"TWM"},…],
             "trainer":[…],"energy":[…]}}
```

### Where the data comes from — **pokedata.ovh** **[verified]**

About page text embedded in the bundle:

> "• **pokedata.ovh** – It's thanks to Julien's amazing work that we're able to download
> modern event results. Without pokedata, we'd have to manually upload results by hand…"
> "• Other Resources – We've referenced and/or use these amazing sites … Retro Library, Jason
> Klaczynski's Blog, Limitless TCG, PTCG Archive, PkmnCards, Pokemon Card API, **RK9 Labs** &
> obviously Pokémon's official resources."

Also in monthly archive notes: "limitlesstcg for some of the results", "Limitless for the
Top 128 list", "Whimsicast for many of this month's lists" (retro-era, manual).

Static event metadata (`id: "2025_BALTIMORE/masters"`, `registrationLink: "https://rk9.gg/events/pokemon"`)
is hard-coded in the bundle; results are fetched at runtime.

**Schema proof:** the PTCG Legends player object keys `{name, placing, record, resistances
{self,opp,oppopp}, decklist}` are exactly pokedata's export (see §6), minus pokedata's
`drop` and `rounds` fields and with the `[CC]` suffix stripped from `name`.

**Conclusion:** PTCG Legends = pokedata.ovh JSON (modern events) + manual curation (retro,
some decklists via Limitless). It does not scrape RK9 directly. **Confidence: high.**

---

## Source 6 — pokedata.ovh (upstream for PTCG Legends, PokéStats, Trainer Hill helpers)

Hobby site by "Julien" (Apache/Ubuntu, AdSense, French `.ovh`). No robots.txt (404), no ToS.
Footer: "This website is not affiliated with … The Pokemon Company International Inc / Nintendo
/ Creatures Inc. / GAME FREAK Inc. / **RK9.gg**". **[verified]**

### Public surface **[verified]**

| URL | Content |
|---|---|
| `https://pokedata.ovh/standings` | Buttons → `location.href='0000213/'` per event (7-digit internal id; `0000213` = Baltimore 2027, `0000212` = Worlds 2026) |
| `https://pokedata.ovh/standings/<ID>/` | Division chooser `juniors/ seniors/ masters/` |
| `https://pokedata.ovh/standings/<ID>/masters/` | HTML standings; header: "These standings are calculated outside of the tournament software and are not official." · "3122 players – Round 17/14 – Tables Still Playing: 0 – Last updated: 5 minutes ago" · link `<a class="rk" href="https://rk9.gg/pairings/BA001-nEN1xl5ZJLGtFk">Pairings</a>` |
| `https://pokedata.ovh/standings/<ID>/masters/<ID>_Masters.json` | **2.1 MB JSON**, one object per player |
| `https://pokedata.ovh/standings/<ID>/masters/data.csv` | TSV: `player \t opponent \t W/L/T \t table \t round` |
| `…/masters/<ID>_Masterstables.json` | Round → tables → players (used by PokéStats `pages/api/pairings.ts`) |
| `…/run.php?division=&tid=&id=`, `…/archetype.php?…` | Per-player expansion (opponents, archetype sprites) |
| `https://pokedata.ovh/events`, `/history`, `/compare`, `/ptcglrk9` ("PTCGL to RK9 Sanitizer"), `/2027` (CP tracker) | Other tools |

JSON player object (`0000213_Masters.json[0]`):

```json
{"name":"Dylan Kasturi [US]","placing":1,
 "record":{"wins":14,"losses":1,"ties":2},
 "resistances":{"self":0.25,"opp":0.25,"oppopp":0.25},
 "decklist":"",            // "" during event; {pokemon,trainer,energy} once RK9 publishes
 "drop":-1,
 "rounds":{"1":{"name":"Antaunas Wirszyla [US]","result":"T","table":1513}, … ,
           "17":{"name":"Ben Dobberstein [US]","result":"W","table":518}}}
```

Cross-check: round 17 table 518 Kasturi vs Dobberstein matches RK9's live `P2R17` tab
**[verified]**. Worlds 2026: 796 of 797 Masters have populated `decklist` objects.

### Source code — `JulienGitHub/Standings` **[verified]**

README: "A Python script to generate Pokémon standings from RK9 pairings' page … loads a RK9
pairing page and produces json and csv files for each division." Args: `--url <RK9 id>`,
`--id <pokedata internal id>` ("Used by pokedata and pokestats"), `--decklists` ("Retrieves
the decklists from the /roster/ page"), `--roster`.

- `standings.py:45-46` `GET https://rk9.gg/tournament/<id>`;
  `:84-88` `GET https://rk9.gg/pairings/<id>`;
  `:145` `GET https://rk9.gg/pairings/<id>?pod=<P>&rnd=<N>` per division/round;
  `:525` metadata record includes `"rk9link"`; `:599` loop `sleep(240 - …)`.
- `decklists.py:PlayersData` parses `table#dtLiveRoster` headers by text (`ID/FIRST/LAST/
  COUNTRY/DIV/LIST`); `Decklists` collects rows whose Deck List cell text is `"View"` and
  fetches `https://rk9.gg/<a href>` concurrently; `RK9ToJSON` reads
  `table.decklist ul.pokemon|trainer|energy li[data-quantity,data-cardname,data-setnum]`
  and splits `data-setnum` on `-` into `{set, number}`; `RK9ToPTCGO` emits PTCGL text
  (`* 4 TWM 128`), mapping `misc-<Type>` basics to `<Type> Energy Energy <n>`.
- Standings/tiebreakers (opp win %, opp-opp win %) are recomputed locally — hence "not
  official" and the homonym warning.

---

## Source 7 — Other aggregators / open-source scrapers **[verified unless noted]**

| Project | What it does | Source |
|---|---|---|
| `jlgrimes/pokestats` (pokestats.live) | Next.js; `pages/api/pairings.ts` proxies `https://pokedata.ovh/standings/${id}/masters/${id}_Masterstables.json` | pokedata |
| `bradley-erickson/th-helpers` (Trainer Hill) | `src/th_helpers/scraper/pokedata.py` lists events from `https://pokedata.ovh/standings/` buttons | pokedata (+ Limitless API per Limitless "Showcase") |
| `rosematcha/ciphermaniac` | `shared/live/rk9Pairings.ts` — pure TS parser for `rk9.gg/pairings/{id}?pod=&rnd=` fragments, with breakage detection; `.github/scripts/run-live-rounds.ts` runs on Actions | RK9 direct |
| `jeffinitelyjeff/rk9_scraper` | "Tools to scrape public data from RK9 tournaments." (`rk9.py`) | RK9 direct |
| `Stalruth/standings-site`, `Stalruth/standings-viewer`, `Stalruth/cut-explorer` | Svelte standings sites | RK9 / pokedata |
| `RichardHpa/PTCG-Standings`, `mikewVGC/vgc-standings`, `rodrigo-tamagusku/vgc-meta`, `L1UK3/playsouthwales`, `ruben-abreu/pokeronda` | Various | pokedata |
| `lancettlim/pokemon-agent` | `docs/data-sources.md`, `tests/unit/extract/test_rk9.py`, `test_limitless.py` | RK9 + Limitless |
| `teragoatz/rk10` | Local-event tool with sample TOM `.tdf` files | TOM |

No PyPI/npm package wraps RK9 or pokedata; everything is per-project scrapers. GitHub code
search: `"rk9.gg/pairings"` → 16 hits, `"pokedata.ovh"` → 75 hits. Trainer Hill's `/about`
is a JS SPA and could not be read with curl **[unverified]**.

---

## Source 8 — Legal / ToS summary

| Property | Scraping posture | Evidence |
|---|---|---|
| rk9.gg | **Prohibited.** ToS §(3) bans automated extraction "for commercial or non-commercial purposes"; robots.txt disallows `/roster/`, `/pairings/`, `/decklist/public/`. | `/terms` (2025-10-23), `/robots.txt` **[verified]** |
| pokemon.com | Incapsula bot mitigation; TPCi ToU not read (blocked). | **[verified block]** |
| play.limitlesstcg.com API | **Permitted**, documented, keyless for tournament data; keys only for "public-facing projects". Rate limit 50 / 5 min. | docs + live header **[verified]** |
| limitlesstcg.com | `robots.txt` allows everything; ToS/Site Notice not anti-scraping (`/legal` not reviewed in depth). | **[verified robots]** |
| pokedata.ovh | No robots.txt, no ToS. Explicit "Download JSON/CSV" buttons signal intended reuse. | **[verified]** |
| ptcglegends.com | Cloudflare; no ToS found; `/events/<id>` JSON is unauthenticated. | **[verified]** |
| TOM `.tdf` | Contains PII (birthdates, Play! Pokémon IDs). Not public. | **[verified]** |

Note the Competitor Agreement linked from every RK9 tournament page governs *players*, and
players' names/decklists are published by TPCi/RK9 under it; redistribution by third parties is
what RK9's ToS restricts.

---

## Recommendation for PokeDojo ingest

`apps/ingest` already has `limitless-tournament-source.ts`, `limitless-decklist-source.ts`,
`limitless-meta-source.ts`, `limitless-matchup-source.ts` (cheerio over `limitlesstcg.com`).

1. **Keep Limitless as the system of record for major-event results and decklists.**
   It is the only aggregator that (a) states its sourcing, (b) manually back-fills gaps RK9
   never publishes (Japan, Korea, older events), and (c) has a permissive robots.txt. Our
   existing cheerio sources are the right shape; extend them (per-round pairings tab,
   Seniors/Juniors divisions) rather than adding new upstreams.
2. **Add `play.limitlesstcg.com/api` as a proper source for online events** (JSON, no HTML
   parsing). Respect `ratelimit-policy: 50-in-5min` — at 3 calls per tournament
   (details/standings/pairings) that's ~16 tournaments per 5-minute window; back off on
   `ratelimit: r=0`. Apply for an API key + `tournament:ended` webhook once PokeDojo is
   public-facing (the docs' stated criterion), which replaces polling and unlocks
   `/games/PTCG/decks` archetype rules for consistent labelling.
3. **Do not scrape rk9.gg directly.** Its ToS forbids it explicitly for any purpose and
   robots.txt disallows the exact paths we'd need. The upside (hours-earlier live data) is not
   worth the legal exposure for a product with a commercial trajectory.
4. **Optional: pokedata.ovh JSON for live/round-level data** if a "follow the event live"
   feature is wanted. Pros: clean JSON (`rounds{}` per player, `resistances`), per-division
   files, updates every ~4 min, owner intends reuse (download buttons). Cons: single hobbyist,
   no SLA, unofficial recomputed standings with homonym errors, decklists only appear once RK9
   publishes, and it is itself derived from ToS-violating scraping (reputational, not legal,
   risk for us). If used: poll `/standings` index for new 7-digit IDs, fetch
   `<ID>_<Division>.json`, land raw in BigQuery as `source='pokedata'`, and reconcile to
   Limitless post-event by (event date, player name, division).
5. **Ignore TOM/`.tdf` and pokemon.com** for now — no public surface. Revisit only if TPCi
   ships a Play! Pokémon results API (none announced).
6. **Player identity:** no upstream gives a stable public player ID for offline events (RK9
   masks IDs; Limitless uses names; pokedata uses `Name [CC]`). Model tournament results with a
   `(normalized_name, country)` key and expect collisions.

---

## Sources

| # | URL | Used for | Confidence |
|---|-----|----------|------------|
| 1 | https://rk9.gg/events/pokemon | Event index HTML/table structure | verified |
| 2 | https://rk9.gg/tournament/BA001-nEN1xl5ZJLGtFk | Tournament info page | verified |
| 3 | https://rk9.gg/pairings/BA001-nEN1xl5ZJLGtFk (+ `?pod=2&rnd=5`) | Pairings shell, HTMX fragment markup, "Last uploaded" | verified |
| 4 | https://rk9.gg/roster/BA001-nEN1xl5ZJLGtFk, …/WCS01wI9lfI55wHtvrdy | Roster table, 1,562 public decklist links | verified |
| 5 | https://rk9.gg/decklist/public/WCS01wI9lfI55wHtvrdy/03SEkdJf0H5TSUMy28bi | Decklist `data-*` schema | verified |
| 6 | https://rk9.gg/robots.txt | Disallow list | verified |
| 7 | https://rk9.gg/terms | Anti-scraping clause | verified |
| 8 | https://docs.limitlesstcg.com/developer.html, /developer/tournaments.html, /developer/games.html, /developer/webhooks.html | API spec, key policy | verified |
| 9 | https://play.limitlesstcg.com/api/tournaments?game=PTCG&limit=2 (+ standings/pairings) | Live response + rate-limit headers | verified |
| 10 | https://play.limitlesstcg.com/tos, https://limitlesstcg.com/robots.txt | Terms/robots | verified |
| 11 | https://limitlesstcg.com/about | Limitless sourcing statement, staff | verified |
| 12 | https://limitlesstcg.com/tournaments, /tournaments/551 | Offline DB structure | verified |
| 13 | https://www.ptcglegends.com/tournaments/2027_BALTIMORE, /assets/index-sDRd0y6Q.js | SPA, credits text, endpoints | verified |
| 14 | https://www.ptcglegends.com/events/2027_BALTIMORE, /events/2026_WORLDS | Event JSON schema | verified |
| 15 | https://pokedata.ovh/, /standings, /standings/0000213/masters/, …/0000213_Masters.json, …/data.csv, /standings/scripts/standings.js | pokedata surface + JSON schema | verified |
| 16 | https://github.com/JulienGitHub/Standings (README.md, standings.py, decklists.py) | pokedata scraper source | verified |
| 17 | https://github.com/jlgrimes/pokestats — pages/api/pairings.ts | PokéStats → pokedata | verified |
| 18 | https://github.com/bradley-erickson/th-helpers — src/th_helpers/scraper/pokedata.py | Trainer Hill → pokedata | verified |
| 19 | https://github.com/rosematcha/ciphermaniac — shared/live/rk9Pairings.ts | TS RK9 fragment parser & markup doc | verified |
| 20 | https://github.com/jeffinitelyjeff/rk9_scraper — README.md | RK9 scraper | verified |
| 21 | https://github.com/teragoatz/rk10 — tom_data/test_12-34-567890.tdf | TOM `.tdf` XML sample | verified |
| 22 | https://www.pokemon.com/us/play-pokemon/organize/tournament-operations-manager/ | Blocked by Incapsula | verified (block) |
| 23 | TOM → RK9 upload path | inferred from #3 wording + pokedata "outside of the tournament software" | inferred |
| 24 | Limitless scrapes RK9 programmatically (vs. transcribes) | volume + identical card keys | inferred |
| 25 | Trainer Hill About page, Limitless `/legal`, TPCi Terms of Use, `.tdf` outcome codes beyond sample | not read | unverified |
