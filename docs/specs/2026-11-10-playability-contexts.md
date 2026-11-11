# Technical Spec — Playability contexts (Live vs in-person)

**Date:** 2026-11-10 · **Status:** Draft — not approved for implementation
**Scope:** `packages/types`, `packages/logic`, `packages/db`, `apps/ingest` (projection), `apps/web` (surfaces), `scripts` (ops CLI)
**Related:** `docs/specs/2026-10-25-ruleset-format-model.md`, `CONTEXT.md` → Ruleset / Standard rotation / Regulation mark

## Problem Statement

PokeDojo models legality as **one boolean per ruleset**, derived from the
regulation mark:

- `isLegalPrinting` (`packages/logic/src/ruleset/ruleset.ts:58`) — Standard is
  `regulationMark >= "H"`, plus banned names.
- `checkLegality` (`packages/logic/src/legality/checker.ts`) reads
  `card.legality`, which the Firestore repository fabricates as
  `{ expanded: true, standard: standardLegal(data) }`
  (`packages/db/src/queries/card-repository-firestore.ts:131`).

Pokémon TCG has **three different dates** for a set, and two different places it
can be played, but our model has neither dimension:

| Fact | Delta Reign (`me06`, `DLR`) |
|---|---|
| Available on Pokémon TCG Live | 2026-11-05 |
| Physical street date | 2026-11-06 |
| Legal at sanctioned in-person events | 2026-11-20 |

`docs/specs/2026-10-25-ruleset-format-model.md:605` records exactly these dates
as prose ("TCG Live receives it 2026-11-05, tournament legality is
2026-11-20"), but nothing consumes them.

### Consequences today

- **Live players are told their deck is illegal.** Delta Reign cards carry no
  regulation mark in Firestore (TCGdex does not publish one yet), so
  `isLegalPrinting` returns `false` and deck audit / card search treat all 141
  cards as not Standard — even though the set is playable on Live right now.
- **Sanctioned play can't be expressed either.** A set that is Live-available
  but not yet tournament-legal is indistinguishable from a rotated set.
- **Expanded is not a check at all** — it is hardcoded `true` for every card
  (`card-repository-firestore.ts:131`).
- **Cards do not carry a release date**, only sets do (`SetInfo.releaseDate`),
  so nothing can be date-gated without a set join.

## Goals

1. Express "playable on TCG Live" and "legal at sanctioned in-person events" as
   first-class, date-gated contexts.
2. Make Delta Reign report Live-legal now and in-person-legal from 2026-11-20,
   without inventing a regulation mark.
3. Keep the ruleset pool (mark-based) and the *context* (where/when) orthogonal:
   availability never makes a rotated card legal, and a mark never makes a
   pre-release card playable.
4. Give the deck auditor enough information to say "this deck is Live-legal but
   not tournament-legal until 2026-11-20" instead of one misleading badge.

## Non-goals

- Real Expanded / GLC legality (the hardcoded `expanded: true` is its own gap).
- TCG Live client quirks (digital-only promos, Live-specific errata).
- Rotating the Standard pool automatically — rotation remains the reg-mark rule.
- Changing classification: `card_functions` and embeddings are independent of
  legality, and prerelease sets can be classified before they are legal.

## Domain Model

### Vocabulary

- **Play context** — *where* a deck is being played. Two values for now:
  - `live` — the Pokémon TCG Live client.
  - `in-person` — sanctioned Play! Pokémon events. _Avoid:_ "tournament"
    (online events exist), "official" (unclear), "physical" (a card is physical
    in both).
- **Set availability** — the dates at which a set becomes playable in each
  context. Set-level, because the announcements are set-level.

If approved, add **Play context** and **Set availability** to `CONTEXT.md` →
Pokémon TCG terms; until then they are spec-local.

### Types (`packages/types`)

```ts
export const PlayContextSchema = Schema.Literal("live", "in-person");
export type PlayContext = Schema.Schema.Type<typeof PlayContextSchema>;

/** ISO dates (YYYY-MM-DD). Set-level facts from announcements, not TCGdex. */
export interface SetAvailability {
  readonly tcgdexId: string;
  readonly liveAt: string;        // playable in the TCG Live client
  readonly physicalAt: string;    // street date (informational)
  readonly sanctionedAt: string;  // legal at sanctioned in-person events
  /**
   * Regulation mark to use when card docs for this set carry none. TCGdex
   * publishes marks late (or never) for prerelease sets; this is the explicit,
   * reviewable fallback. Null means "no fallback — rely on the card doc".
   */
  readonly fallbackRegulationMark: null | string;
  /** Announcement the dates were read from — provenance for a hand-curated row. */
  readonly sourceUrl: string;
}
```

### Data (`packages/logic`)

A committed table, one row per set whose dates differ from the defaults — the
same posture as `RETIRED_SET_IDS` (`packages/logic/src/set-catalog/retired-ids.ts`):

```ts
export const SET_AVAILABILITY: readonly SetAvailability[] = [
  {
    fallbackRegulationMark: "J", // confirm against the printed card before merging
    liveAt: "2026-11-05",
    physicalAt: "2026-11-06",
    sanctionedAt: "2026-11-20",
    sourceUrl: "https://www.pokemon.com/us/pokemon-tcg/mega-evolution-delta-reign",
    tcgdexId: "me06",
  },
  // …
];
```

Rules:

- **The table is hand-curated** — one reviewed commit per set, citing the
  announcement in `sourceUrl`. No release-calendar feed is ingested (decided
  2026-11-10): the dates are few, change rarely, and a wrong automated parse is
  worse than a one-line diff a reviewer can check.
- A set **not** in the table is treated as `liveAt = physicalAt = sanctionedAt =
  setReleaseDate` — correct for everything released before the table existed,
  and explicit about the default.
- Dates are announcement facts. TCGdex cannot supply them: for `me06` it reports
  `legal: { standard: false, expanded: true }` (booleans, tracking **sanctioned**
  legality, with no Live date), and its `releaseDate` is the street date only.
- `fallbackRegulationMark` is a per-set hint, not a mark assignment: sets can mix
  marks (30th Celebration has J and I cards), so it only applies to cards whose
  own doc has no mark.

### Functions (`packages/logic`)

```ts
export interface PlayabilityInput {
  readonly name: string;
  readonly regulationMark: null | string; // card doc value
  readonly setId: string;                 // tcgdex set id
}

/** Mark-based pool membership, unchanged, with the availability fallback. */
export function isInRulesetPool(card: PlayabilityInput, ruleset: Ruleset): boolean;

/** Pool membership AND the context's availability date has passed. */
export function isPlayable(
  card: PlayabilityInput,
  ruleset: Ruleset,
  context: PlayContext,
  now: string, // ISO date, injected for testability
): boolean;
```

Semantics:

- `isPlayable` = `isInRulesetPool` **and** `availabilityFor(setId)[context] <= now`.
- `now` is always injected; no `Date.now()` inside pure logic (matches the
  strict-purity rule in `packages/logic`).
- Unknown set → fall back to the card's mark only (today's behaviour), never to
  "legal".
- `in-person` never becomes `live` (a set can be tournament-legal and temporarily
  unavailable on Live — e.g. Live delays).

## Surfaces

### Deck audit (`packages/logic`, `apps/web`)

`checkLegality` takes a context and returns both:

```ts
interface PlayabilityResult {
  readonly live: boolean;
  readonly inPerson: boolean;
  readonly inPersonFrom: null | string; // ISO date when the set becomes legal
  readonly reasons: readonly PlayabilityReason[]; // rotated | not-available-yet | banned
}
```

The audit runs both contexts and reports one line per deck: "Live-legal ·
tournament-legal from 2026-11-20". No default context is chosen for the player;
both are shown (a tournament-prep product should not silently pick Live).

### Card pages and the ops CLI

- Card pages/badges: "Legal on Live" and "In-person legal from 20 Nov 2026".
- `pnpm ops cards --id me06-001` prints the same two lines (the CLI is the
  domain-grounding tool, per `docs/agents/domain-grounding.md`).

### Ingest

- No new source work. The projection only writes the set's availability fields
  (or the UI joins through `SET_CATALOG`).
- Optional: store TCGdex's set-level `legal.standard` flag as a cross-check and
  alert when it disagrees with `sanctionedAt <= now` (a date move or a data lag).
- The indexer stays legality-independent, so prerelease sets can be classified
  (this is the Delta Reign case: classify now, flag as not yet tournament-legal).

## Alternatives considered

1. **Card-level `legal` flags from TCGdex.** They exist (`TcgdexCardFull.legal`)
   but are booleans with no dates and mirror sanctioned legality, so they cannot
   express "Live now, in-person later". Storing them would duplicate the
   mark-derived answer.
2. **Derive everything from `releaseDate`.** Wrong: Live availability and
   sanctioned legality move independently (2026-11-05 / 11-20), and dates get
   announced and revised before release.
3. **Reuse the format window (`TEF-DLR`).** The window is an advisory decklist
   label (`docs/specs/2026-10-25-ruleset-format-model.md`), not a legality
   predicate, and it has no Live/in-person split.
4. **A per-set mark fallback only (no dates).** Fixes Delta Reign's pool
   membership but keeps "Live now / in-person later" unexpressible.

## Open questions (decide before implementation)

1. **Who owns `fallbackRegulationMark`?** Recommendation: the set row, verified
   against a printed card, and removed when TCGdex starts publishing marks.
2. **Do we ever need a "digital-only" context?** (TCG Live exclusives, cards
   that never ship physically.) Out of scope here; note it before adding a
   third value.
3. **Expanded/GLC.** They stay `regMarkMin: null`, which is coarse but separate
   from this spec. Their availability dates would reuse the same table.

## Verification

- Unit tests in `packages/logic` for `isPlayable`:
  - `me06` on 2026-11-19 → Live `true`, in-person `false`; on 2026-11-20 → both
    `true`.
  - A rotated set with a past `sanctionedAt` → `false` (mark gate still wins).
  - Unknown set with a mark → today's behaviour; unknown set without a mark →
    `false`.
  - A set absent from the table uses `setReleaseDate`.
- Deck-audit test with a Delta Reign deck: reports Live-legal, in-person from
  2026-11-20.
- `pnpm ops cards --id me06-001` shows both lines (manual QA).
- `pnpm lint && pnpm typecheck && pnpm test`.

## Risks

- **Date accuracy.** Dates can move; a wrong `sanctionedAt` makes the auditor
  confidently wrong. Every date change is a reviewed commit, and the card page
  shows the date it is relying on.
- **Mark fallback drift.** A wrong `fallbackRegulationMark` admits an illegal
  card. Keep it null except for sets TCGdex has not marked, and verify against a
  printed card.
- **Naming collision.** `CONTEXT.md` already defines *ruleset* and *format*; the
  new term must be **play context** to avoid a fourth meaning for "format".
- **Scope creep into Expanded.** Fixing the hardcoded `expanded: true` is
  tempting but separate; do not fold it in.
