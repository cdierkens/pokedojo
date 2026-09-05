# Pokémon TCG Content Creator Audit

Prioritized audit of Pokémon TCG content creators/sources for ingesting into the newsletter, Learn & Play academy, and training scenarios. Every entry was checked against a primary source (the creator's own channel/site) on or before 2026-09-05.

Last updated: 2026-09-05

## Recovery Route for the User's Reddit Thread

**Thread:** [Can anyone recommend any actual Pokemon TCG content creators?](https://www.reddit.com/r/pkmntcg/comments/1vxnfv3/can_anyone_recommend_any_actual_pokemon_tcg/) — r/pkmntcg, u/OscarJD17, flair "New Player Advice", score 47, 68 comments, created 2026-08-25.

**Working route: the Arctic Shift Reddit archive API** (`arctic-shift.photon-reddit.com`) — not Reddit itself.
- Post: `GET /api/posts/ids?ids=1vxnfv3` → full post JSON ✅
- Comments: `GET /api/comments/tree?link_id=1vxnfv3&limit=100` → 79 comments ✅

**Routes that FAILED (all blocked/dead):** old.reddit.com & www.reddit.com & api.reddit.com (interstitial/WAF), pullpush.io (empty), redlib/libreddit instances (nerdvpn.de = Gandalf JS bot-wall, catsarch = Anubis PoW wall, perennialte.ch = 403, privacydev.net = 502, cow.rip = Cloudflare, most others DNS-dead), archive.org (no snapshot), Jina Reader (`r.jina.ai`) = Cloudflare challenge, direct web search of the exact title (no excerpts surfaced).

### What the thread recommends

The OP asked for creators who actually *play the game* (not pack-openings/price content). Consensus recommendations, in rough order of frequency:

| Creator | # of separate commenters | What they're praised for |
|---|---|---|
| **AzulGG** | ~10 | Best competitive/learning content; walks through decision-making in PTCGL; 8 Regional wins (most all-time); "GOAT" |
| **OmniPoke** | ~6 | Best current-meta breakdowns, top-10 decklists, tournament results, upcoming decks |
| **Tricky Gym** (Andrew Mahone) | ~5 | Best tabletop videos, top-tier production, Full Grip Games event commentary |
| **ZapdosTCG** | ~4 | Daily gameplay, decklists, "people whose releases affect the meta" |
| **FTW (ForTheWinTCG)** | ~5 | Fun rogue/anti-meta content (noted as juvenile tone by some) |
| **Bruce Builds Decks** | ~4 | Creative deck-building challenges ("835 Deck Challenge"); "makes YOU understand the game on a deeper level" |
| **LittleDarkFury (LDF)** | ~4 | Entertainment + meme/interesting decks |
| **Tim Danklin** | ~4 | Gameplay, "the TCG's equivalent of WolfeyVGC", meta/beating-the-meta |
| **TrustYourPilot** | ~4 | Plays every deck; teaches what works *and* what doesn't; rulings deep-dives |
| **Celio's Network** | ~3 | Meta/deck theory, interviews with top players, Substack |
| **Uncommon Energy** | ~3 | Podcast + challenge/retro battle videos |
| **PTCG Radio** | ~2 | News |
| **Rahul Reddy** | ~2 | (in top-comment list) |
| **Rowan Stavenow** | 1 | Tabletop locals, play-by-play of lines/thought processes |
| **Whimsicast** | 1 | Game history, retro content |
| Also named: 10types (criticized — "bad at playing *and* explaining the game"), Pilot, Haychie, AllOutBlitzle, RubyRetro, Paraspectre, Gaia Storm TCG (ES), Strategic TCG (Expanded), shuckle TCG (retro), Ember Power TCG, Professor Gnome, Rare TCG, PokeHam, Chef Husky, LRR Tabletop, scythertcgpov (TikTok), Pokemon Trainer Nguyen (@royalillest), Shuffle Squad (shut down — Zach Lessage now on Metafy). |

Notable qualitative comments: Azul "probably the best" for *understanding and improving* in-game play but too advanced for absolute beginners; LDF/TrustYourPilot/FTW are "entertainment first"; 10types actively panned; ZapdosTCG voice/tone polarizing.

---

## Candidate Creators Catalog

Verified against primary sources (channel pages, podcast listings, site). Subscriber counts are approximate and come from the cited listing (Feedspot's list or the YouTube page itself), not from live APIs.

| Creator | Platform | URL | Covers | Cadence | Value | Accessibility | Already covered by existing ingest? | Notes |
|---|---|---|---|---|---|---|---|---|
| **AzulGG** | YouTube + own site | [youtube.com/@AzulGG](https://azul.gg/) / [azul.gg/blogs/decklists](https://azul.gg/blogs/decklists) | Competitive PTCGL gameplay w/ decision-making commentary, deck profiles, card reveals | ~daily | **HIGH** | ✅ YouTube API + transcripts | Partial — surfaces only if a title matches one of 3 keyword queries; not channel-scoped | 8 Regional wins (per r/pkmntcg thread); ~91.5K subs (Feedspot). Also co-hosts Uncommon Energy. |
| **OmniPoke** | YouTube | [youtube.com/@OmniPoke](https://www.youtube.com/@OmniPoke) | Top-10 decklists, meta/matchup analysis, tournament recaps | ~1–2/wk | **HIGH** | ✅ YouTube API + transcripts | Partial (keyword search only) | Verified active Jun 2026 ("Top 10 Decks from Chaos Rising"). |
| **Tricky Gym** (Andrew Mahone) | YouTube + Twitch | [youtube.com/@TrickyGym](https://www.youtube.com/channel/UC35KRaWGA7hQ5De40GG_7Fw) | Tabletop gameplay, retro formats (Gym Leader Challenge), set reviews, Full Grip Games event coverage | Weekly videos; 20h/wk Twitch | **HIGH** | ✅ YouTube API + transcripts; trickygym.com lists decklists | Partial | 6x Worlds competitor; ex-PokéBeach writer. Verified active (recent Neopets Battledome TCG video). |
| **ZapdosTCG** | YouTube | [youtube.com/@ZapdosTCG](https://www.youtube.com/@ZapdosTCG) | Daily decklists, gameplay, tournament vlogs | Daily | **HIGH** | ✅ YouTube API + transcripts | Partial | ~137K subs (Feedspot); verified active Aug 2026. |
| **Celio's Network** (Luke Morsa) | YouTube + Substack + Metafy | [celiosnetwork.substack.com](https://celiosnetwork.substack.com/) / [youtube.com/@CeliosNetwork](https://www.youtube.com/@CeliosNetwork/videos) | Meta tier lists, conversion-rate analysis, interviews with top players; Substack = long-form strategy (win conditions, primers, tier lists) | YouTube ~weekly; Substack irregular | **HIGH** | ✅ Substack has standard RSS (`celiosnetwork.substack.com/feed`); YouTube has transcripts | **NOT covered** — no Substack source exists today | 839 Substack subs; "Orlando Regionals 2026 Tier List", "Post Rotation Primer" verified live. Coaching via Metafy (paid). |
| **Rahul Reddy** | YouTube + Twitch | [youtube.com/c/RahulReddy](https://www.youtube.com/channel/UCc6p3ALAsltaZmXS4onBDzw) | Deck profiles, league-cup tournament reports, gameplay | ~2–4/mo | **HIGH** | ✅ YouTube API + transcripts | Partial | 5th place NAIC 2026 (pokemoncard.io deck page verified). |
| **ForTheWinTCG (FTW)** | YouTube + site | [youtube.com/@ForTheWinTCG](https://www.youtube.com/@ForTheWinTCG) | Rogue/anti-meta decks, "can I win with X" challenges | ~daily | **MED-HIGH** | ✅ YouTube API + transcripts; forthewintcg.com deck lists | Partial | 54K subs, 1.7K videos (YouTube page, verified). |
| **LittleDarkFury (LDF)** | YouTube | [youtube.com/littledarkfury](https://www.youtube.com/littledarkfury) | Entertainment-first: meme/interesting decks, gameplay | ~daily | **MED** | ✅ YouTube API + transcripts | Partial | Verified active 2026-09-04 (video listing). Thread notes "entertainment, not learning." |
| **Tim Danklin** | YouTube | [youtube.com/@TimDanklin](https://www.youtube.com/watch?v=R6qGPpgi2w4) | Meta & beating-the-meta decks, gameplay, event drama/judge stories | ~2–4/wk | **MED** | ✅ YouTube API + transcripts | Partial | Verified active Jun 2026. |
| **TrustYourPilot** | YouTube + Twitch | [youtube.com/@TrustYourPilotTCG](https://www.youtube.com/@TrustYourPilotTCG) | Plays every viable deck, rogue deck experiments, **rulings deep-dives** (e.g. Mega Lucario "up to X" ruling) | ~daily | **MED** | ✅ YouTube API + transcripts | Partial | Rulings videos overlap pokemon-rules/pokegym content but add community-verified analysis. |
| **Bruce Builds Decks** | YouTube | [youtube.com/@BruceBuildsDecks](https://www.youtube.com/watch?v=8wZCZtDb0vw) | Creative deck-building (random-Pokémon deck challenges), "835/1000 Deck Challenge" | Weekly | **MED-HIGH** | ✅ YouTube API + transcripts | Partial | Strong candidate for academy "deconstructing a deck" grounding. |
| **Uncommon Energy** | Podcast (RSS) + YouTube | RSS: [podcasters.spotify.com/pod/show/uncommonenergy](https://podcasters.spotify.com/pod/show/uncommonenergy); [Apple Podcasts](https://podcasts.apple.com/us/podcast/id1614098696) | Weekly competitive meta + news podcast (AzulGG + Chip Richey), retro battle challenge videos | Weekly, 213 eps | **HIGH** | ✅ RSS feed is native fetch; episodes mirrored to YouTube (`@uncommonenergypodcast` / `@uncommon_energy`) | **NOT covered** — no podcast source exists | Verified active 2026-08-05 (Ep 213). |
| **Meta Pod** | Podcast (RSS) | RSS: [podcasters.spotify.com/pod/show/metapodtcg](https://podcasters.spotify.com/pod/show/metapodtcg); [Apple](https://podcasts.apple.com/us/podcast/id1517065166) | Weekly meta + news podcast (gyrosean + AtrociousJake); also posts decklists to pokemoncard.io | Weekly, 294 eps | **HIGH** | ✅ RSS feed native; YouTube mirror [UCWcPqrzElSZKqYOIkMgOZuw](https://www.youtube.com/channel/UCWcPqrzElSZKqYOIkMgOZuw) | **NOT covered** | Verified active Sep 2026 (Ep 294 "Worlds of Doom"). |
| **PTCG Radio** (Ross) | YouTube + Patreon podcast | [youtube.com/@Ptcgradio](https://www.youtube.com/@Ptcgradio) | Set reveals, pre-release promos, product/pull-rate news | ~daily | **MED** | ✅ YouTube API + transcripts | Partial — news overlaps pokebeach-articles/pokemon-news | ⚠️ `ptcgradio.com` domain is DNS-dead (matches strategy-sources.md) — the **channel is alive**. |
| **Chef Husky** | YouTube | [youtube.com/@ChefHusky](https://www.youtube.com/shorts/A9tPt2K78Vw) | Rogue/Team-Rocket decks, "fun" approach | ~2–4/wk | **MED** | ✅ YouTube API + transcripts | Partial | Verified active Jun 2026. |
| **Rowan Stavenow** | YouTube + Cut or Tap + Metafy | [youtube.com/@UCyNueWH-TVwMB7gLbylMT7g](https://www.youtube.com/@UCyNueWH-TVwMB7gLbylMT7g); [cutortap.com/author/rowan...](https://www.cutortap.com/author/rowan-stavenowgmail-com/) | Tabletop locals gameplay with play-by-play of lines/alternatives; **game-theory articles** (hand-reading, prize-mapping) | Weekly | **HIGH** | ✅ YouTube; Cut or Tap = article site (verify scrape-ability); Metafy guides are paid | Partial | Ranked #17 NA; 3rd Milwaukee Regional '25 (Limitless player profile verified). |
| **Whimsicast** | YouTube + note.com + X | [youtube.com/@Whimsicast](https://www.youtube.com/@Whimsicast); [note.com/whimsicast](https://note.com/whimsicast) | **Retro format** deck history (309-deck retro collection), "Greatest Sets of All Time" | Irregular (~monthly) | **MED** | ✅ YouTube; note.com (Japanese, fetchable) | **NOT covered** — retro content is a genuine gap | Verified active Mar 2026. Grounding for retro/legacy academy content. |
| **Strategic TCG** | YouTube | [youtube.com/@StrategicTCG](https://www.youtube.com/watch?v=TPp-nwUeUGw) | **Expanded format** gameplay/decklists | ~2/wk | **MED** | ✅ YouTube API + transcripts | Partial | Niche (Expanded) — no existing Expanded source. Verified active Mar–Apr 2026. |
| **AllOutBlitzle** (James Kowalski) | YouTube + Metafy | [metafy.gg/@alloutblitzle](https://metafy.gg/@alloutblitzle) | Competitive analysis; **NAIC 2026 champion** (Clefairy/Mega Kangaskhan) | Irregular | **MED** | ✅ YouTube; Metafy = paid | Partial | ⚠️ Posted a "retires from Pokemon TCG" video 2026-03-24 yet won NAIC 2026-06-14 — treat activity as uncertain. |
| **Paraspectre** | YouTube + Bluesky | [youtube.com/@Paraspectre](https://www.youtube.com/channel/UC05_VFP15..) | Vintage TCG, **Pokémon TCG for Game Boy Color**, retro set reviews | Weekly-ish | **LOW-MED** | ✅ YouTube API + transcripts | Partial | ~33K subs (Feedspot); collector/nostalgia angle, low strategy value. |
| **The Sableyes** | YouTube | [youtube.com/@TheSableyes](https://www.youtube.com/channel/UC6ZBtvoVx..) | PTCGL/PTCGO deck profiles, "how to play competitively" | Irregular (cadence unverified) | **MED** | ✅ YouTube API + transcripts | Partial | ~23K subs (Feedspot); channel verified but last-activity not confirmed in this audit. |
| **Ember Power TCG** | YouTube | [youtube.com/@EmberPowerTCG](https://www.youtube.com/watch?v=uj_eqdjT5CM) | Card reveals, fossil/mega analysis | ~1–2/wk | **LOW** | ✅ YouTube API | Partial | Very small (136 views on a May 2026 video); niche analysis. |
| **10types** | YouTube | [youtube.com/channel/UCGt88fXOvxhyXZrj5MDKQwQ](https://www.youtube.com/channel/UCGt88fXOvxhyXZrj5MDKQwQ) | Daily "pick" videos | Daily | **LOW** | ✅ YouTube API | Partial | Community-panned in the thread ("bad at playing, explaining, and scripting"); skip. |

**Mentioned in thread but not prioritized:** Pilot, Haychie, Rare TCG, PokeHam, Professor Gnome, shuckle TCG, RubyRetro, Gaia Storm TCG (ES — non-English), Pokemon Trainer Nguyen, scythertcgpov (TikTok), LRR Tabletop, SneakerTalk TCG, Celio's Network co-hosts. None verified in depth; non-English and entertainment-flavored ones are **LOW** for PokeDojo.

---

## New Source Opportunities

Tied to the source architecture in `apps/ingest/src/sources/`, `docs/agents/data-sources.md`, and `agent-patterns/adding-ingest-source.md`.

### 1. Channel-scoped YouTube source — `youtube-creators` ✅ HIGH value, MED work
Today `youtube-community` only discovers via 3 keyword queries ("pokemon tcg competitive", "pokemon tcg deck profile", "pokemon tcg tournament") with a 30-day window and 25 results/query (`apps/ingest/src/main.ts:105-109`). Top creators are caught only haphazardly, and consistent series (e.g. OmniPoke "Top 10 Decks", Tricky Gym tabletop, Celio's tier lists) are missed.

**Work:** add a `youtube-creators` source mirroring `youtube-community-source.ts` but iterating over a configured channel list (via YouTube Data API `searchVideos` with `channelId` param, or each channel's uploads playlist), then reuse the existing transcript + `isOnTopic` (pass-through for TCG Live titles, blocks Pocket/other games) + BQ MERGE path. Register in `main.ts`, add `pokedojo-youtube-creators-daily` scheduler in `infra/ingest.ts`, write `youtube-creators-source.test.ts` modeled on the existing `youtube-community-source.test.ts`.

**Seed channel list (10):** AzulGG, OmniPoke, Tricky Gym, ZapdosTCG, Celio's Network, Rahul Reddy, ForTheWinTCG, Tim Danklin, TrustYourPilot, Bruce Builds Decks. The `isOnTopic` blocklist (`content-filter.ts`) already handles Pocket/Digimon/etc., and all these channels are physical-TCG focused, so collector-openings from mixed channels (e.g. ZapdosTCG booster-box openings) would still be caught — consider a secondary title allowlist if that noise appears.

### 2. Podcast RSS source — `podcast-rss` (generic RSS/Atom) ✅ HIGH value, MED work
No podcast is ingested today. Uncommon Energy (213 eps) and Meta Pod (294 eps, weekly, active this week) are the two highest-value competitive meta podcasts, both with plain RSS feeds on Spotify for Creators (anchor.fm) that need no Chrome.

**Work:** add a generic `podcast-rss` source (like the `sixprizes` example in `adding-ingest-source.md`) — `discover()` parses each feed's `<item>`, `work()` writes title/description/link/pubDate to BQ (`category: "podcast"` or `"meta-analysis"`). Transcribing episodes is the heavy lift; both shows also publish the same episode as a YouTube upload, so pair the RSS metadata with the existing YouTube transcript pipeline (link by title) — or ingest descriptions only and keep transcripts out of scope for v1. Register in `main.ts` + scheduler.

### 3. Substack/strategy-blog RSS — `substack-rss` ✅ HIGH value, LOW-MED work
Celio's Network Substack (`celiosnetwork.substack.com/feed`) has tier lists, post-rotation primers, and win-condition essays — exactly the grounding material for the academy — and Substack feeds are plain RSS (native fetch, no Chrome). This is the single cheapest high-value win in the audit.

**Work:** extend the same generic RSS source with a configured feed list (or a tiny dedicated source). Verify the feed shape at discover-time; Substack feeds expose `title/description/content:encoded` so full body is available. Rowan Stavenow's Cut or Tap articles (`cutortap.com`) are a possible second feed — **verify scrape-ability before committing** (not tested here).

### 4. Expand `youtube-community` queries ✅ MED-HIGH value, LOW work
Cheap incremental coverage without a new source: add queries such as `"pokemon tcg rogue deck"`, `"pokemon tcg expanded"`, `"pokemon tcg tabletop"` to the `queries` array in `main.ts`. Rogue/Expanded content (Chef Husky, Strategic TCG, FTW) is a genuine gap vs. pure meta coverage.

### 5. Retro-format source (Whimsicast) ⚠️ MED value, LOW work
Whimsicast's retro format history + deck collections would ground retro/legacy academy lessons and are not covered anywhere. Reachable via YouTube transcripts or note.com scraping. Lower priority than 1–3.

### Recommended Priority
1. **Channel-scoped YouTube source** (`youtube-creators`) — guaranteed daily competitive content from 10 verified channels, reuses existing transcript/BQ machinery
2. **Substack RSS** (Celio's Network) — cheapest high-value deep-strategy articles
3. **Podcast RSS** (Uncommon Energy + Meta Pod) — weekly meta analysis, RSS is native-fetch
4. **Expand youtube-community queries** — low-effort rogue/expanded coverage
5. **Retro source** (Whimsicast) — fills the retro gap

---

## Confirmed Dead / Low Value

| Item | Status | Evidence |
|---|---|---|
| `ptcgradio.com` | ❌ DNS-dead | Already in strategy-sources.md; re-confirmed: the **YouTube channel** "PTCG Radio" is alive (verified Jun 2026 videos) — domain ≠ channel |
| Redlib/Libreddit instances | ❌ Not usable | nerdvpn.de = Gandalf JS bot-wall, catsarch.com = Anubis PoW, perennialte.ch 403, privacydev.net 502, cow.rip Cloudflare, most others DNS-dead (tested 2026-09-05) |
| archive.org snapshot of thread | ❌ None | `wayback/available` returned empty for `reddit.com/r/pkmntcg/comments/1vxnfv3` |
| pullpush.io for thread | ❌ Empty | Returns no submission/comments for `1vxnfv3` (user pre-tested) |
| **Shuffle Squad** (Zach Lessage) | ⚠️ Shut down | Thread confirms channel shut down; Lessage now writes/posts on Metafy (paid) |
| **Metafy.gg guides/coaching** | ⚠️ Paid-only | AllOutBlitzle, Celio's, Rowan Stavenow, Lessage sell coaching/guides there — not ingestable as-is |
| **PokeRev / UnlistedLeaf / Leonhart / Maxmoefoe / Z&G Emporium** | ❌ LOW | Collector/market-opening entertainment; per pokemonpricing.com roundup, "primarily entertainment first" — no physical-TCG strategy value |
| **PokePrices creator directory** | ❌ LOW | Verified fetch: only 8 creators, all collector-focused (Mew/Sandshrew collectors, grading) — no competitive strategy |
| **10types** | ❌ LOW | Community consensus in thread: poor playing *and* production quality |
| **The Metapod Cast** (soundcloud.com/themetapodcast) | ⚠️ Confusion | Different, amateur/old show; the active show is **Meta Pod** (294 eps) — don't conflate |
| **reddit.synth.download / adminforge / diffraction mirrors** | ❌ Not usable | Returned wrong-site or error pages for the thread (verified 2026-09-05) |

## Overlap notes (avoid double-ingesting)

- **PTCG Radio** news content largely duplicates pokebeach-articles / pokemon-news / pokegym news → don't add as a dedicated source; only relevant if the newsletter wants set-reveal breadth.
- **Rulings videos** (TrustYourPilot, Whimsicast) overlap the `pokemon-rules` source, but add community interpretation — OK as optional enrichment.
- Reddit r/pkmntcg is already ingested by `reddit-posts` (`apps/ingest/src/sources/reddit-posts-source.ts` targets r/pkmntcg; note `docs/agents/data-sources.md` still says "r/PTCG" — the doc is stale, the code is authoritative). The weekly "Meta Monday"/"Deck Help" threads would flow through automatically; no new Reddit source needed.
- youtube-community already catches *some* videos from the above channels; the catalog's "Partial" rows mean exactly this — the gap is consistency and channel-agnostic coverage, which is what the new channel-scoped source fixes.

## Sources

- Thread + comments: Arctic Shift API `arctic-shift.photon-reddit.com/api/posts/ids?ids=1vxnfv3` and `/api/comments/tree?link_id=1vxnfv3`
- Channel verification: each channel's YouTube page / channel URL as listed in the catalog; subscriber counts from Feedspot "60 Pokemon TCG YouTubers" (videos.feedspot.com/pokemon_tcg_youtube_channels/) and YouTube page metadata
- Podcast feeds: podscan.fm/podchaser/Apple Podcasts listings for Uncommon Energy & Meta Pod; Substack for Celio's Network
- Existing ingest architecture: `apps/ingest/src/main.ts`, `apps/ingest/src/sources/youtube-community-source.ts`, `apps/ingest/src/content-filter.ts`