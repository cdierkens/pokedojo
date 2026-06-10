# Deck Identity Radar — Behavioral Spec

**Date:** 2026-06-10
**Status:** Draft
**Replaces:** Archetype-specific cluster audit (current `auditDeck` output)

## Overview

A deck health analysis tool that produces a **radar chart showing the strategic identity** of a user's deck across 7 axes, with optional archetype overlay and coaching feedback. Replaces the current cluster-based audit with a coaching-oriented design that explains trade-offs rather than flagging "missing" cards.

## Problem

The current deck audit shows:
- Raw cluster IDs and truncated role descriptions
- 13-card "missing" lists for clusters the user chose not to run
- No explanation of WHY cards belong together
- Deficit framing ("you're missing X") instead of identity framing ("here's what your deck IS")

Users need to understand their deck's strategic shape and whether their card choices form a coherent game plan.

## Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Primary output | Radar chart (spider/web) | Instantly shows deck "shape" — intuitive for all skill levels |
| Axes | 7 axes from Academy Build guide | Already defined in our educational content; familiar to users |
| Scoring method | Card role classification (multi-role, strength 1-10) | Static lists break on new cards; roles capture what cards DO |
| Classification | LLM (Gemini) on first encounter, cached in Firestore | Self-healing — no bulk pipeline needed; grows organically |
| Archetype overlay | Compute from profile's core cards using same role system | Always consistent, no separate storage needed |
| Coaching text | Context-aware rules about trade-offs | Low scores aren't inherently bad — depends on overall strategy |
| Orphan detection | Cross-axis contradiction rules | "Rare Candy without Stage 2" is a real problem, not a style choice |

## The 7 Axes

Derived from Academy Build guide chapters (`/academy/build/`):

| # | Axis ID | Display Name | What It Measures |
|---|---------|-------------|-----------------|
| 1 | `draw-search` | Draw & Search | Card flow volume — draw supporters, search items, Pokémon draw engines |
| 2 | `consistency-setup` | Consistency & Setup | Plan reliability — evolution line integrity, ball density, redundancy |
| 3 | `energy-accel` | Energy & Acceleration | Power timing — energy count sufficiency, acceleration methods |
| 4 | `gust-targeting` | Gusting & Prize Targeting | Target selection — gust effects, prize manipulation |
| 5 | `disruption-control` | Disruption & Control | Opponent interference — hand disruption, energy removal, locks |
| 6 | `recovery-tech` | Recovery & Tech | Resilience — resource recovery, tech flexibility |
| 7 | `switching-mobility` | Switching & Mobility | Repositioning — switch effects, retreat options, pivot Pokémon |

## Card Role Classification

### Schema

Each card's roles are stored in a dedicated `card_roles` collection, keyed by card ID:

```typescript
interface CardRoles {
  roles: CardRoleEntry[];
  classifiedAt: string;       // ISO timestamp
  classifiedBy: "llm" | "manual";
}

interface CardRoleEntry {
  axis: AxisId;
  strength: number;  // 1-10, how strongly this card fills this role
}

type AxisId =
  | "draw-search"
  | "consistency-setup"
  | "energy-accel"
  | "gust-targeting"
  | "disruption-control"
  | "recovery-tech"
  | "switching-mobility";
```

### Multi-Role Examples

| Card | Roles |
|------|-------|
| Judge | `draw-search: 6`, `disruption-control: 7` |
| Ultra Ball | `draw-search: 5`, `consistency-setup: 8` |
| Boss's Orders | `gust-targeting: 10` |
| Crushing Hammer | `disruption-control: 7` (coin flip reduces strength) |
| Night Stretcher | `recovery-tech: 8` |
| Rare Candy | `consistency-setup: 9` |
| Buddy-Buddy Poffin | `consistency-setup: 9`, `draw-search: 3` |

### Classification Flow (Self-Healing)

1. User submits decklist → parse card names
2. For each unique card name, query Firestore `cards` collection for `roles` field
3. Collect unclassified cards (no `roles` field or `roles` is empty)
4. If unclassified cards exist:
   a. Fetch full card text from Firestore (attacks, abilities, effects)
   b. Batch all unclassified cards into one Gemini call
   c. Parse response → write `roles` back to each card's Firestore document
   d. Use freshly classified roles for scoring
5. If all cards already classified → proceed directly to scoring

### LLM Classification Prompt

```
You are a Pokémon TCG expert. Classify each card's strategic role(s) in competitive deck building.

The 7 strategic axes are:
1. draw-search — Cards that draw new cards from deck or search for specific cards
2. consistency-setup — Cards that make your game plan more reliable (evolution support, bench setup, redundancy)
3. energy-accel — Cards that attach energy faster than the 1/turn manual attachment
4. gust-targeting — Cards that force specific opposing Pokémon into the Active spot
5. disruption-control — Cards that interfere with opponent's resources (hand, energy, abilities, stadiums)
6. recovery-tech — Cards that retrieve resources from discard pile or prizes
7. switching-mobility — Cards that move your own Pokémon between Active and Bench

For each card, rate ONLY the axes where the card contributes meaningfully (strength ≥ 3).
Strength scale: 1-10 where 10 = best-in-format for that role, 5 = moderate contribution, 3 = minor contribution.

Consider:
- Coin-flip effects reduce strength by ~2 (unreliable)
- Conditional effects (only works when behind, only works on certain types) reduce strength by 1-3
- Cards that serve multiple roles should be rated on each independently
- Pokémon with draw/search Abilities rate on those axes even if they also attack
- Energy cards themselves do NOT get energy-accel scores (that's for acceleration beyond 1/turn)

Cards to classify:
{card_name}: {full_card_text}
...

Respond in JSON:
[
  { "name": "Card Name", "roles": [{ "axis": "axis-id", "strength": N }, ...] },
  ...
]
```

## Deck Scoring Algorithm

### Raw Score Calculation

For each axis:
```
raw_score(axis) = Σ (card_copies × card_strength_for_axis) for all cards in deck
```

### Normalization

Each axis has a benchmark representing a "fully invested" deck for that role:

| Axis | Benchmark (raw score for 10/10) | Rationale |
|------|--------------------------------|-----------|
| draw-search | 80 | ~12 cards averaging strength 6-7 |
| consistency-setup | 70 | ~8-10 cards averaging strength 7-8 |
| energy-accel | 40 | Most decks don't go all-in on accel |
| gust-targeting | 35 | 3-4 strong gust cards is "maxed" |
| disruption-control | 50 | Heavy disruption decks run 6-8 cards |
| recovery-tech | 30 | 2-4 recovery cards is standard max |
| switching-mobility | 30 | 3-4 switch effects is "full" |

```
normalized_score(axis) = min(10, raw_score(axis) / benchmark × 10)
```

### Consistency & Setup: Contextual Modifiers

The `consistency-setup` axis has additional rules beyond card counting:

1. **Evolution line check:** For each evolution in the deck, verify Basic count ≥ Stage 1/2 count. Penalize -1 per incomplete line.
2. **Rare Candy check:** If deck has Stage 2 Pokémon but no Rare Candy, penalize -2.
3. **Single-copy penalty:** Key Pokémon at 1 copy (excluding tech attackers) penalize -0.5 each.
4. **Ball density bonus:** If total ball cards ≥ 10, bonus +1.

## Archetype Overlay

When the deck matches an archetype (existing matcher logic):

1. Take the archetype profile's `coreCards` + median variable card inclusions
2. Build a "reference deck" representing the typical winning list
3. Score the reference deck through the same 7-axis system
4. Display as a dotted outline behind the user's filled radar

This shows "here's what the typical winning Dragapult looks like" vs "here's YOUR Dragapult."

## Coaching Engine

### Principles

1. **Never say "you're missing X"** — frame as identity and trade-offs
2. **Low scores are OK** if compensated by another axis or deck strategy
3. **Only flag problems** when trade-offs don't make strategic sense
4. **Link to academy chapters** for learning opportunities

### Trade-Off Rules

```typescript
interface TradeOffRule {
  condition: string;       // when this pattern is detected
  acceptable: string;      // why it might be fine
  problematic: string;     // when it's actually a problem
  suggestion?: string;     // what to consider
}
```

Example rules:

| Low Axis | OK If | Problem If |
|----------|-------|-----------|
| switching-mobility | Primary attackers have ≤1 retreat OR recovery is high | High-retreat attackers + no recovery |
| disruption-control | Setup speed is high (aggressive rush) | Deck is slow AND has no disruption |
| recovery-tech | Deck wins in 3-4 turns (aggro) | Deck plays long game + no recovery |
| energy-accel | Attackers cost 1-2 energy | Attackers cost 3+ energy + no accel |
| draw-search | Has Pokémon-based draw engine on bench | No draw supporters AND no draw Pokémon |

### Coaching Text Generation

Template-based (not LLM) for V1:

```
"Your deck leans into {highest_axes} at the cost of {lowest_axes}. 
{trade_off_assessment}
{specific_suggestions if problematic}"
```

Examples:
- "Your deck leans into Disruption & Control at the cost of Switching. This works because Dragapult's 1 retreat cost gives natural mobility — you don't need dedicated switch cards."
- "Your deck has strong Draw & Search but low Energy Acceleration. Your attackers need 2 energy each — with only manual attachment, you'll need 2 turns per attacker. Consider adding acceleration to match your aggressive draw engine."

## Orphan Watch

Detects cards that imply a package but are missing their counterpart:

| Orphan Pattern | Detection Rule |
|----------------|---------------|
| Rare Candy without Stage 2 | Has Rare Candy + no Stage 2 Pokémon in deck |
| Stage 2 without Rare Candy | Has Stage 2 + no Rare Candy (rare edge case — some don't need it) |
| Counter Catcher while ahead | Counter Catcher + deck's strategy is aggressive/fast (unlikely to be behind) |
| Evolution with missing Basic | Has Stage 1/2 but fewer Basics than needed |
| Energy type mismatch | Energy types in deck don't match any attacker's cost |

## Output Structure

```typescript
interface DeckIdentityResult {
  // Primary: radar chart data
  radar: RadarScore[];
  
  // Optional: archetype overlay
  archetypeOverlay?: {
    archetype: string;
    confidence: "exact" | "partial";
    radar: RadarScore[];
  };
  
  // Coaching feedback
  coaching: CoachingNote[];
  
  // Orphan warnings (only if detected)
  orphans: OrphanWarning[];
  
  // Cards that couldn't be classified (edge case)
  unclassifiedCards: string[];
}

interface RadarScore {
  axis: AxisId;
  label: string;          // display name
  score: number;          // 0-10 normalized
  rawScore: number;       // pre-normalization sum
  topContributors: string[]; // top 3 cards driving this score
  academyLink: string;    // link to relevant academy chapter
}

interface CoachingNote {
  type: "strength" | "trade-off" | "suggestion";
  text: string;
  relatedAxes: AxisId[];
}

interface OrphanWarning {
  card: string;
  issue: string;
  suggestion: string;
}
```

## Web Route Changes

### `/toolbelt/deck-audit` Action

Updated flow:
1. Parse decklist (existing)
2. Classify any untagged cards (new — Gemini batch call)
3. Score deck across 7 axes (new)
4. Match archetype (existing)
5. If matched: compute archetype overlay scores (new)
6. Run coaching engine (new)
7. Run orphan detection (new)
8. Return `DeckIdentityResult`

### UI Components

1. **RadarChart** — SVG radar/spider chart with 7 axes
   - User's scores as filled polygon
   - Archetype overlay as dotted polygon (if matched)
   - Hover/tap on axis shows top contributors
2. **CoachingPanel** — Expandable cards with coaching notes
   - Links to academy chapters
3. **OrphanBadges** — Warning pills (only shown if orphans detected)

## Dependencies

- Existing: `parseDecklist`, archetype `matcher`, Firestore client, Gemini service
- New: card classifier, axis scorer, coaching engine, orphan detector, RadarChart component
- Modified: `cards` Firestore documents gain `roles` field

## Migration

- Existing `basilAudit` function → deprecated (replaced by axis scoring)
- Existing `auditDeck` function → deprecated (replaced by full identity result)
- Existing archetype profiles → still used for overlay, unchanged
- Card classification grows organically — no backfill required (but recommended)

## Testing Strategy

- **Unit tests** in `packages/logic`:
  - Axis scorer with mock card roles
  - Coaching engine rules
  - Orphan detection patterns
  - Normalization math
- **Integration tests**:
  - Full deck → identity result (with pre-classified cards in fixtures)
  - Classification prompt generation (no actual LLM call)
- **E2E test**:
  - Paste Dragapult deck → verify radar renders with 7 axes
  - Verify coaching text appears
  - Verify archetype overlay when matched

## Out of Scope (V1)

- Real-time card text updates from TCG API (use Firestore cache)
- Historical tracking of a user's deck evolution over time
- Matchup-specific recommendations ("against Gardevoir, boost your disruption")
- Deck generation / auto-suggest cards to add
- Comparison between two user decks
- Community radar sharing

## Open Questions

1. **Benchmark tuning:** The normalization benchmarks (80, 70, 40, etc.) are estimates. Should be validated against 5-10 real competitive decks to ensure scores feel right.
2. **Card text freshness:** When card text changes (errata), should we re-classify? Probably not a V1 concern.
3. **Batch classification latency:** If a new set drops and someone decks 15 new cards, the first audit takes ~5 seconds. Acceptable per user confirmation.
