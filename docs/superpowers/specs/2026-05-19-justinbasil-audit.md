# JustinBasil Content Audit

**Date:** 2026-05-19
**Purpose:** Map all scraped JustinBasil content to PokeDojo MVP status. Each piece serves two potential purposes:
1. **Content Source** — material to re-write in PokeDojo's voice for the Archive
2. **Glossary Data** — raw text for term extraction, frequency counting, and definition enrichment

**Key Principle:** Glossary extraction happens regardless of content status. Even "Out of Scope" articles contain valuable TCG terminology.

---

## Status Legend

| Status | Meaning |
|---|---|
| **KEEP — Evergreen** | Timeless, Standard-focused. Re-write in PokeDojo voice. |
| **KEEP — Modernize** | Valuable but needs current meta/rotation updates. Re-write + update. |
| **Out of Scope** | Non-Standard formats or content not aligned with competitive Standard focus. Glossary extraction only. |
| **Never** | Personal, commercial, or irrelevant. Do not use. |

---

## Content Inventory

### Deck Building Guide (`/guide/`)

| File | Title | Status | Notes |
|---|---|---|---|
| `guide.md` | Table of Contents | KEEP — Evergreen | Master index, needs restructuring |
| `guide/introduction.md` | Introduction | KEEP — Evergreen | Good foundation, re-write in PokeDojo voice |
| `guide/limits.md` | Limits — What You Can and Can't Put Into Your Deck | KEEP — Evergreen | Fundamental rules, timeless |
| `guide/fakes.md` | Identifying Fake Cards | KEEP — Evergreen | Practical, always relevant |
| `guide/knowing-the-cards.md` | Getting to Know the Cards | KEEP — Evergreen | Core knowledge, timeless |
| `guide/crafting-your-deck.md` | Crafting Your Deck | KEEP — Evergreen | Core theory |
| `guide/deck-strategy.md` | Deck Strategy | KEEP — Evergreen | Core theory |
| `guide/deck-structure.md` | Deck Structure | KEEP — Evergreen | Core theory |
| `guide/main-attacker.md` | The Main Attacker | KEEP — Evergreen | Core theory |
| `guide/secondary-attackers.md` | Secondary Attackers | KEEP — Evergreen | Core theory |
| `guide/draw.md` | Draw Cards | KEEP — Evergreen | Core theory |
| `guide/search.md` | Pokemon Search | KEEP — Evergreen | Core theory |
| `guide/gusting.md` | Gusting and Repulsion | KEEP — Evergreen | Core theory |
| `guide/energy.md` | Energy and Acceleration | KEEP — Evergreen | Core theory |
| `guide/consistency.md` | Consistency and Setup | KEEP — Evergreen | Core theory |
| `guide/switching.md` | Switching and Prize Denial | KEEP — Evergreen | Core theory |
| `guide/recovery.md` | Recovery and Rebound | KEEP — Evergreen | Core theory |
| `guide/disruption.md` | Disruption | KEEP — Evergreen | Core theory |
| `guide/damage.md` | Damage Control | KEEP — Evergreen | Core theory |
| `guide/testing.md` | Testing | KEEP — Evergreen | Core theory |
| `guide/proxies.md` | Proxies — What They Are and How to Use Them | KEEP — Evergreen | Practical guide |
| `guide/shortcuts.md` | Deck Building Shortcuts | KEEP — Evergreen | Practical |
| `guide/deck-stencil.md` | A Deck Stencil | KEEP — Evergreen | Practical template |
| `guide/net-decking.md` | Net Decking | KEEP — Evergreen | Concept, timeless |
| `guide/meta.md` | Meta Decks | KEEP — Modernize | Needs current meta context |
| `guide/budget.md` | Budget Decks | KEEP — Modernize | Needs current meta context |
| `guide/buying-cards.md` | Buying Cards for Your Deck | KEEP — Evergreen | Practical, mostly timeless |
| `guide/appendix1.md` | Set Symbols and Abbreviations | KEEP — Modernize | Needs current sets |
| `guide/appendix2.md` | Noteworthy Cards in Standard | KEEP — Modernize | Needs current Standard sets |
| `guide/appendix4.md` | Some Deck Math | KEEP — Evergreen | Timeless |
| `guide/appendix5.md` | Pre-release Deck Building | KEEP — Evergreen | Timeless advice |

### Main Pages

| File | Title | Status | Notes |
|---|---|---|---|
| `deck-building.md` | Deck Building (hub) | KEEP — Evergreen | Hub page, needs restructuring |
| `deck-building-1.md` | Deck Building (duplicate?) | Out of Scope | Appears to be duplicate of deck-building.md |
| `what-to-play.md` | What to Play | KEEP — Modernize | Meta decks, budget, alternate formats — keep Standard, drop rest |
| `play.md` | Play | Out of Scope | Links to leagues/tournaments, not content |
| `play/where.md` | Where to Play | Out of Scope | Tournament links, not content |
| `about.md` | About | Never | Personal Q&A about JustinBasil |
| `home.md` | Home | Never | Landing page, personal links |
| `index.md` | Index | Never | Landing page, personal links |
| `search.md` | Search | Never | Site search page |
| `discord.md` | Discord | Never | Community invite, not content |
| `external.md` | External Resources | Out of Scope | Links to other sites, not our content |
| `other-tools.md` | Other Tools | Out of Scope | Links to other tools |
| `tools.md` | Tools | Out of Scope | Links to tools |
| `gifts.md` | Gift Guide | Never | Commercial content |
| `newreleases.md` | New Releases | KEEP — Modernize | Needs current set releases |
| `new.md` | What's New | Out of Scope | Site changelog |
| `resources.md` | Resources | Out of Scope | Links to external resources |
| `translations.md` | Translations | Out of Scope | Card translations, not competitive content |
| `videos.md` | Videos | Out of Scope | Video archive, not written content |
| `battle-academy.md` | Battle Academy | Out of Scope | Links to Battle Academy products |

### Formats (`/formats/`)

| File | Title | Status | Notes |
|---|---|---|---|
| `formats.md` | Alternate Formats (hub) | Out of Scope | Lists non-Standard formats |
| `formats/reporting.md` | Illegal Deck Process | Out of Scope | Tournament admin process |

**All format-specific content is Out of Scope:**
- Eternal (`eternal.md`)
- 345, Aceless, Dream, Pauper, Quick Draw, Theme Pool, Type Focus
- Unova (BLW-LTR), Kalos (XY-EVO), Alola (SUM-CEC), Galar (SSH-CRZ), Paldea (SVI-on)
- Gym Leader Challenge (GLC)
- Narode

### Meta Decks (`/meta/`)

| Status | Notes |
|---|---|
| KEEP — Modernize | Meta deck analysis — needs current Standard meta. Extract decklists, update analysis. |

### New Decks (`/new-decks/`)

| Status | Notes |
|---|---|
| KEEP — Modernize | New deck announcements — needs current meta context. |

### Rotation (`/rotation/`)

| Status | Notes |
|---|---|
| KEEP — Modernize | Rotation content — needs current rotation dates and sets. |
| `rotation-2025.md` | Rotation 2025 | KEEP — Modernize | Needs update for current rotation cycle |

### Visual Set Lists (`/visual/`)

| Status | Notes |
|---|---|
| Out of Scope | Set-by-set visual card lists. Valuable for glossary extraction but not for re-hosting. Too much content, not competitive strategy. |

### Set Lists (`/set-lists/`)

| Status | Notes |
|---|---|
| Out of Scope | Raw set lists. Glossary extraction only. |

### Proxies (`/proxies/`)

| Status | Notes |
|---|---|
| Out of Scope | Proxy card images. Not content. |

### Translations (`/translations/`)

| Status | Notes |
|---|---|
| Out of Scope | Card text translations. Glossary extraction only. |

### Videos (`/videos/`)

| Status | Notes |
|---|---|
| Out of Scope | Video archive. Glossary extraction only. |

### Highlights (`/highlights/`)

| Status | Notes |
|---|---|
| Out of Scope | Tournament highlights. Glossary extraction only. |

### League (`/league/`)

| Status | Notes |
|---|---|
| Out of Scope | JustinBasil's online league content. Not our content. |

### Resources (`/resources/`)

| Status | Notes |
|---|---|
| Out of Scope | External resource links. Not our content. |

### S (`/s/`)

| Status | Notes |
|---|---|
| Out of Scope | Image assets. Not content. |

---

## Summary

| Status | Count | Purpose |
|---|---|---|
| **KEEP — Evergreen** | ~25 | Re-write in PokeDojo voice. Core deck building theory. |
| **KEEP — Modernize** | ~8 | Re-write + update with current meta/rotation. |
| **Out of Scope** | ~15 | Glossary extraction only. Non-Standard formats, links, archives. |
| **Never** | ~7 | Do not use. Personal, commercial, irrelevant. |

## Glossary Extraction Priority

All scraped content should be processed for glossary terms, but with this priority:

1. **High Priority** — Deck Building Guide (`/guide/`), Meta content (`/meta/`, `/new-decks/`), What to Play. Rich in competitive terminology.
2. **Medium Priority** — Format descriptions (even Out of Scope ones contain useful slang and concepts), Rotation content.
3. **Low Priority** — Visual set lists, translations, videos. Minimal competitive terminology.

## Content Creation Workflow

Each KEEP piece gets its own GitHub issue. Workflow:
1. Issue created with source material reference and proposed outline
2. Collaborative re-write in PokeDojo voice
3. User handles larger rewrites to establish voice patterns
4. Voice patterns stored in a reference file for AI to follow
5. Gradually increase AI autonomy as voice model matures
