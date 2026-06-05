# TCG Knowledge Pipeline — Spec

**Status:** Approved  
**Date:** 2026-06-04  
**Author:** Chris + Copilot  

## Goal

Ingest official Pokémon TCG rules, errata, banned lists, and tournament documentation into a structured knowledge base that serves:
1. **LLM context** — grounding for content review, article writing, scenario generation
2. **Programmatic consumers** — deck checker legality, quiz validation, card interaction logic

## Architecture

```
pokemon.com (BrowserScraper)
  ├── Fetches rules resource page
  ├── Follows links to PDFs + web pages
  └── Downloads PDFs to temp storage
          │
          ▼
BQ: raw_items (source='pokemon-rules')
  ├── category: rulebook | errata | banned-list | tournament-handbook
  │             | penalty-guidelines | promo-legality | alt-play-handbook
  ├── content_type: pdf_text | html
  └── content: extracted raw text
          │
          ▼
Transformer: rules-normalizer
  ├── Routes by category to extraction strategy
  ├── PDF docs: pdfjs-dist text → Gemini structuring pass → markdown
  ├── HTML tables: parse → JSON + summary markdown
  ├── HTML lists: parse → JSON + summary markdown
  └── Dual output: .md (LLM context) + .json (programmatic)
          │
          ▼
Change detection
  ├── Content hash comparison against existing docs/knowledge/*.md
  ├── If changed: open PR via GitHub API with diff summary
  └── If unchanged: no-op
```

## Source: `pokemon-rules`

### Scraping Strategy

Uses existing `BrowserScraper` service (spawns headed Chrome, passes Imperva WAF via persistent cookie context).

**Entry point:** `https://www.pokemon.com/us/play-pokemon/about/tournaments-rules-and-resources`

**Documents to capture (TCG-relevant):**

| Document | Type | Category |
|---|---|---|
| Pokémon TCG Rulebook | PDF | `rulebook` |
| TCG Errata | HTML/PDF | `errata` |
| Pokémon TCG Banned Card List | HTML | `banned-list` |
| Pokémon TCG Tournament Handbook | PDF | `tournament-handbook` |
| Play! Pokémon Penalty Guidelines | PDF | `penalty-guidelines` |
| Pokémon TCG Promo Card Legality Status | HTML | `promo-legality` |
| Pokémon TCG Alternative Play Handbook | PDF | `alt-play-handbook` |
| Play! Pokémon Tournament Rules Handbook | PDF | `tournament-rules` |

### BQ Schema (extends existing `raw_items`)

- `source`: `'pokemon-rules'`
- `source_item_id`: document slug (e.g., `tcg-rulebook-2026-q2`)
- `category`: see table above
- `content_type`: `'pdf_text'` or `'html'`
- `content`: raw extracted text
- `metadata`: `{ pdfUrl, pageCount, extractedAt, sourcePageUrl }`

## Transformer: `rules-normalizer`

### Extraction Strategies (per category)

| Category | Input | Strategy | Output |
|---|---|---|---|
| `rulebook` | PDF text | pdfjs-dist → Gemini structuring (heading hierarchy) | `.md` |
| `tournament-handbook` | PDF text | pdfjs-dist → Gemini structuring | `.md` |
| `tournament-rules` | PDF text | pdfjs-dist → Gemini structuring | `.md` |
| `penalty-guidelines` | PDF text | pdfjs-dist → Gemini structuring | `.md` |
| `alt-play-handbook` | PDF text | pdfjs-dist → Gemini structuring | `.md` |
| `errata` | HTML/PDF | Parse table rows | `.md` + `.json` |
| `banned-list` | HTML | Parse list entries | `.md` + `.json` |
| `promo-legality` | HTML | Parse table | `.md` + `.json` |

### Gemini Structuring Prompt (for PDFs)

Input: raw text extracted from PDF via pdfjs-dist  
Output: clean markdown with proper heading hierarchy, numbered sections preserved, tables formatted

Prompt objectives:
- Preserve all content faithfully (no summarization)
- Add markdown headings (`#`, `##`, `###`) matching document structure
- Format tables as markdown tables
- Preserve numbered rule references (e.g., "Section 7.3.2")
- Remove page headers/footers/page numbers

### Structured JSON Schemas

**errata.json:**
```typescript
interface ErrataEntry {
  cardName: string;
  setCode: string;        // e.g., "SVI"
  collectorNumber?: string;
  originalText: string;
  correctedText: string;
  effectiveDate: string;  // ISO date
  category: "attack" | "ability" | "rule-text" | "hp" | "weakness" | "retreat";
}
```

**banned-list.json:**
```typescript
interface BannedCard {
  cardName: string;
  setCode: string;
  collectorNumber?: string;
  format: "standard" | "expanded" | "all";
  banDate: string;        // ISO date
  reason?: string;
}
```

**promo-legality.json:**
```typescript
interface PromoLegality {
  cardName: string;
  promoCode: string;      // e.g., "SWSH001"
  legalDate: string;      // ISO date when it becomes legal
  format: "standard" | "expanded";
  equivalentPrint?: string; // Set + number of equivalent print
}
```

## Output Structure

```
docs/knowledge/
├── rules/
│   ├── tcg-rulebook.md
│   ├── errata.md
│   ├── errata.json
│   ├── banned-list.md
│   └── banned-list.json
├── tournament/
│   ├── tournament-handbook.md
│   ├── tournament-rules.md
│   ├── penalty-guidelines.md
│   ├── promo-legality.md
│   ├── promo-legality.json
│   └── alt-play-handbook.md
└── meta/
    ├── sources.md          # Source URLs + last-scraped dates
    └── changelog.md        # Auto-appended when content changes
```

### Frontmatter (all .md files)

```yaml
---
title: "Pokémon TCG Rulebook"
sourceUrl: "https://pokemon.com/..."
lastScraped: "2026-06-04T00:00:00Z"
contentHash: "sha256:abc123..."
version: "2026-Q2"
category: "rulebook"
---
```

## Change Detection & PR Flow

1. Transformer generates new markdown/JSON
2. Compare `contentHash` against existing file's frontmatter hash
3. If different:
   - Create branch `chore/knowledge-update-YYYY-MM-DD`
   - Commit updated files
   - Append entry to `docs/knowledge/meta/changelog.md`
   - Open PR with title `chore(knowledge): update {changed_docs}`
4. If same: log "no changes detected" and exit

## Schedule

- **Frequency:** Weekly (Sunday 06:00 UTC)
- **Trigger:** Ingest scheduler (same as other sources)
- **Manual:** Can be triggered via CLI: `pnpm ingest --source=pokemon-rules`

## Dependencies

- `pdfjs-dist` — PDF text extraction
- `@google-cloud/vertexai` (Gemini) — structuring pass
- Existing: `BrowserScraper`, `BigQuery` client, `gh` CLI (for PR creation)

## Error Handling

| Error | Strategy |
|---|---|
| Imperva block (stale context) | Retry with fresh context capture; alert if 3 consecutive failures |
| PDF download timeout | Retry 2x with backoff; skip document, log warning |
| Gemini structuring failure | Fall back to raw text with minimal formatting |
| Content hash unchanged | No-op (success, no PR) |
| GitHub PR creation failure | Log error, keep local files for next run |

## Non-Goals (this iteration)

- Fine-tuning a model on this data (future)
- Real-time rules lookup API (future — could add Firestore collection later)
- Automated integration into deck checker logic (requires separate PR to wire `banned-list.json` into `@pokedojo/logic`)
- Video game / Pokémon GO / UNITE rules (TCG only)

## Future Extensions

1. Wire `errata.json` + `banned-list.json` into deck checker (`packages/logic`)
2. Load knowledge docs as system context in scenario generation pipeline
3. Build a "rules assistant" that answers TCG rules questions grounded in these docs
4. Add card interaction database (abilities that modify rules, e.g., "Abilities don't work" Stadium effects)
