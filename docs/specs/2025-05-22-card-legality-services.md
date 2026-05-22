# Card Legality & Content Validation Services

**Date**: 2025-05-22
**Status**: Approved
**Goal**: Composable services that determine card legality across all content surfaces, plus a user-facing card checker tool that drives organic acquisition.

---

## Problem

PokeDojo content (scenarios, glossary examples, articles, tournament transcriptions) references specific Pokémon TCG cards. Cards rotate out of Standard format annually, and new sets add cards quarterly. We need automated, composable validation that:

1. Identifies whether referenced cards are Standard-legal
2. Detects functional reprints (same card name, newer legal print)
3. Powers a public "Can I still play this?" tool for SEO/acquisition
4. Annotates historical content with rotation status

---

## Canonical Card Identity

**Format**: TCG Live / Limitless TCG export format

```
{count} {card name} {setCode} {collectorNumber}
```

**Card Reference**: `{setCode} {collectorNumber}` (e.g., `SSP 76`)

- Set codes: 2-4 uppercase characters matching TCG Live app
- Collector numbers: bare integers, no leading zeros
- Energy type notation: `{G}`, `{F}`, `{W}`, `{L}`, `{P}`, `{D}`, `{Y}`, `{M}`, `{R}`, `{N}`

**Set code mapping**: TCGdex provides `abbreviation.official` per set (e.g., `sv08` → `SSP`). No manual mapping table needed.

**Migration**: Existing seed data using TCGdex IDs (`sv08-001`) will be migrated to canonical format (`SSP 1`). Project is fresh — no legacy burden.

---

## Architecture

### Module Structure

```
packages/logic/src/
  legality/
    checker.ts              — pure: given card data, return legality status
    content-auditor.ts      — Effect: scan content for card refs, produce audit report
    reprint-finder.ts       — Effect: find all prints of a card name, identify legal ones
    types.ts                — LegalityResult, AuditReport, ReprintInfo

  decklist/
    parser.ts               — pure: parse TCG Live export format into structured data
    types.ts                — DecklistEntry, DecklistSection, ParsedDecklist

  card-registry/
    resolver.ts             — Effect: resolve "SSP 76" → full card info from snapshot
    set-mapping.ts          — Effect: bidirectional setCode ↔ tcgdexId mapping
    repository.ts           — abstract CardRepository interface (Effect Tag)
    types.ts                — CardReference, SetInfo, ResolvedCard

packages/db/src/
  cards/
    card-repository-firestore.ts  — CardRepository implementation (Firestore legality index)

apps/ingest/src/
  legality-sync.ts          — periodic job: fetch all card legality from TCGdex → Firestore

apps/web/app/routes/
  check.tsx                 — smart input: single card or decklist paste
  cards.$setCode.$number.tsx — SEO card pages (dynamic, server-rendered)
```

### No Barrel Files

Direct imports to specific modules. Feature folders for colocation only.

```ts
import { parseDecklistExport } from "@pokedojo/logic/decklist/parser";
import { checkLegality } from "@pokedojo/logic/legality/checker";
import { CardResolver } from "@pokedojo/logic/card-registry/resolver";
```

---

## Service Design

### Pure Functions (no dependencies)

#### `decklist/parser.ts`

```ts
parseDecklistExport(raw: string): ParsedDecklist
```

Handles: section headers, card lines, energy notation, special characters, footer. Returns structured sections with typed entries.

#### `legality/checker.ts`

```ts
checkLegality(card: ResolvedCard): LegalityResult
```

Returns:
```ts
interface LegalityResult {
  cardId: string;          // "SSP 76"
  name: string;            // "Latias ex"
  legal: { standard: boolean; expanded: boolean };
  regulationMark: string;  // "H"
  set: { code: string; name: string; releaseDate: string };
}
```

No predictions (no `rotatesAt`). Factual data only.

### Effect Services (I/O boundary)

#### `card-registry/resolver.ts`

```ts
CardResolver: Effect service
  resolve(ref: CardReference): Effect<ResolvedCard, CardNotFoundError, CardRepository>
```

Reads from the legality index snapshot.

#### `card-registry/set-mapping.ts`

```ts
SetMapping: Effect service
  fromLiveCode(code: string): Effect<SetInfo, SetNotFoundError, CardRepository>
  fromTcgdexId(id: string): Effect<SetInfo, SetNotFoundError, CardRepository>
```

#### `legality/reprint-finder.ts`

```ts
ReprintFinder: Effect service
  findReprints(cardName: string): Effect<ReprintInfo[], never, CardRepository>
```

Returns all prints of a card name with legality status per print. Powers the "Can I still use this?" tool.

#### `legality/content-auditor.ts`

```ts
ContentAuditor: Effect service
  auditScenario(scenario: DecisionScenario): Effect<AuditReport, never, CardRepository>
  auditProse(markdown: string): Effect<AuditReport, never, CardRepository>
  auditDecklist(decklist: ParsedDecklist): Effect<AuditReport, never, CardRepository>
```

**Prose heuristic**: Flag a card name only if ALL prints of that name have rotated out of Standard. If any print is still legal, the reference is considered valid.

#### `card-registry/repository.ts` (abstract interface)

```ts
interface CardRepository {
  getCard(setCode: string, number: string): Effect<ResolvedCard | null, RepositoryError>
  getCardsByName(name: string): Effect<ResolvedCard[], RepositoryError>
  getAllSets(): Effect<SetInfo[], RepositoryError>
}

const CardRepository = Context.GenericTag<CardRepository>("@pokedojo/CardRepository");
```

---

## Data Strategy

### Legality Index (Firestore)

Lean documents (~200 bytes each) for all ~15,000+ English cards:

```ts
{
  id: "SSP-76",              // Firestore doc ID
  setCode: "SSP",
  number: "76",
  name: "Latias ex",
  regulationMark: "H",
  legal: { standard: true, expanded: true },
  setName: "Surging Sparks",
  releaseDate: "2024-11-08",
  supertype: "Pokémon",
  tcgdexId: "sv08-076"      // for CDN image resolution
}
```

Rich display data (images, attacks, abilities) fetched from TCGdex CDN at render time — not stored.

### Sync Cadence

- **Weekly automated sync**: full legality refresh from TCGdex API
- **Manual trigger**: `pnpm ingest:sync-legality` for set release days
- **Annual rotation**: same sync handles it — TCGdex flips `legal.standard` flags

### User-Facing Tool Freshness

- Primary: reads from Firestore snapshot (fast, no external dependency)
- Fallback: 24h TTL cache-miss to live TCGdex API (handles "new card not in snapshot yet")

---

## User-Facing Acquisition Tool

### `/check` — Smart Card Checker

Single input box with smart detection:
- Single card name → search mode (fuzzy match, show all prints + legality)
- Multi-line paste with set codes → decklist audit mode (per-card legality report)
- Section headers detected (`Pokémon:`) → full decklist parse

### `/cards/:setCode/:number` — SEO Card Pages

Dynamic server-rendered pages. One per card print. Content:
- Card name, set, regulation mark
- Standard/Expanded legality status
- Image (from TCGdex CDN)
- If rotated: links to legal reprints of same card
- Structured data (JSON-LD) for search engines

SEO target: "is [card name] legal in standard 2025" queries.

---

## Implementation Order

1. **Types & parser** — `packages/logic/decklist/` and shared types
2. **Card registry** — `packages/logic/card-registry/` + abstract repository
3. **Legality services** — `packages/logic/legality/`
4. **Firestore implementation** — `packages/db/src/cards/`
5. **Ingest sync job** — `apps/ingest/src/legality-sync.ts`
6. **Migrate seed data** — rewrite scenario card IDs to canonical format
7. **Web routes** — `/check` and `/cards/:setCode/:number`
8. **CLI validation** — `pnpm validate:scenarios` using ContentAuditor

---

## Out of Scope (Future)

- Card image scanning/OCR
- Deck building suggestions
- Meta analysis (what's winning tournaments)
- Price tracking
- Full offline card database
