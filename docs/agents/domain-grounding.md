# Pokémon TCG Domain Grounding

Grounding reference for agents that review or implement code which reasons about
cards, rules, legality, or gameplay. Load this before reviewing or writing any
code that touches the card domain — the card function search/classifier, deck
checker/auditor, scenario player, kata content, glossary, or ingest card pipeline.

**The single rule:** card text, legality, and mechanics are **facts**, not opinions.
Verify every card claim against the source of truth. Never rely on training data.

---

## 1. Card facts

- **Source of truth:** the Firestore `cards` collection (populated by the TCGdex →
  card-normalizer pipeline). Read it via:
  - `pnpm ops cards <name>` — fuzzy name lookup (dedupes to latest print)
  - `pnpm ops cards --id <SET-NNN>` — unambiguous printing lookup
  - `CardSearch.getByDocId` / `CardRepository` in code
- **Card doc ID:** `{tcgdexSetId}-{localId}` (e.g. `sv08-076`, `30th-c-001`); set ids may
  contain `-`/`.`, so split on the last dash. Live refs (`SSP 76`) resolve via the set's
  `liveCode` field and `paddingWidth` from the `sets` collection — never hardcode.
- **Never** assert a card's effect, damage, ability, or attack from memory or training
  data. If a review or implementation references a card's behavior, the card text
  **must** have been fetched from the registry in this session.
- A card's `category` (Pokémon/Trainer/Energy), `trainerType` (Item/Supporter/…),
  `stage`, `regulationMark`, and `types` all come from the registry — they may be
  `null` for old or special printings. Treat `null` as unknown, not as a default.

## 2. Game rules (the ones that get code wrong)

- **Damage counters vs damage.** "Put N damage counters on …" is NOT "deal N damage".
  One damage counter = 10 HP. Counters bypass the damage step entirely.
- **Weakness & Resistance** apply only to damage that is *dealt* (goes through the
  damage step). Effects that *place damage counters* ignore Weakness/Resistance.
- **Knock Out** = damage counters ≥ remaining HP, regardless of whether "damage" was
  dealt. Placing counters can KO.
- **Retreat** is a distinct action from a switch effect. A "switch" (Switch, Air Balloon,
  Latias ex) is not a "retreat" even though both move the Active Pokémon.
- **Special conditions** (Poison/Burn/Sleep/Confusion/Paralysis) are applied by
  effects, not by damage.

## 3. Legality and errata

- **Standard legality is name-based, not print-based** (reprint legality): a card name
  is Standard-legal iff *any* printing has `regulationMark >= "H"`. An old printing of
  a legal name is legal — but the search/dedup returns the H-on print (current text).
- **Regulation marks:** `D`…`J` (letter printed on modern cards). Standard = H-on.
  Older cards have `null` regulationMark.
- **Legality is a function of ruleset** (`Ruleset` in `@pokedojo/logic`): use
  `isLegalPrinting(card, ruleset)` / `legalNamesFor(cards, ruleset)`.
  `RULESET_RULES.standard.regMarkMin` is the single owner of the Standard floor
  (currently `"H"`) — never compare `regulationMark` inline. A `null` mark (e.g. 30th
  Anniversary sets) is never Standard-legal. Only Standard has a populated pool today;
  other rulesets fail with `RulesetNotPopulatedError`.
- **Errata:** a reprint with functionally changed text means the old printing must be
  played with the newest wording. Search always surfaces the H-on print, so errata is a
  deck-checker concern, not a search concern — but the *function* must match the current
  print's text, not the old printing's.

## 4. Gameplay taxonomy (card functions)

The `card_functions` taxonomy classifies cards by *function*. The four verbs most
prone to conflation — a classifier or search change must keep them distinct:

| Verb | Meaning | Source | Examples |
|---|---|---|---|
| `gust` | Force an **opponent's** Pokémon (bench→active) | supporter / item / ability / attack | Boss's Orders, Prime Catcher, Counter Catcher, Hariyama |
| `pivot` | Switch/retreat **your own** Active Pokémon | item / tool / ability / supporter | Switch, Air Balloon, Latias ex |
| `snipe` | Damage a **single** opponent's bench Pokémon | attack / ability | Fezandipiti ex "Cruel Arrow", Dusknoir "Cursed Blast" |
| `spread` | Damage across **multiple** opponent Pokémon | attack / ability | Dragapult ex "Phantom Dive", Froslass |

- `gust` is *never* "damages the bench". An effect that merely puts damage on a bench
  Pokémon is `snipe` or `spread`, not `gust`.
- The full 24-verb list + definitions live in `packages/logic/src/card-function/taxonomy.ts`
  (`CARD_FUNCTION_DEFINITIONS`) — the single source of truth, injected into prompts and
  used for validation.

### Mechanic facets come from `suffix`

The only mechanic marker on our `cards` docs is `suffix` (`ex` / `EX`, lower-cased
at match time). `subtypes` is `null` on every Standard-legal card today, so never
derive Mega/Tera/ACE SPEC from it — if a new mechanic appears, it shows up as a
new `suffix` value first. `energyType` is stored as tcgdex `Normal`/`Special`;
the `energyType` facet exposes it as `basic`/`special`.

## 5. Where the domain facts live in code

| Fact | Source of truth |
|---|---|
| Card text / attributes | Firestore `cards` — `pnpm ops cards` |
| Standard-legal names (H-on) | `CardRepository.getAllStandardCardNames` |
| Card function verbs + definitions | `packages/logic/src/card-function/taxonomy.ts` |
| Reprint legality | `packages/logic/src/legality/` (`findReprints`, `content-auditor`) |
| Golden classifier eval | `packages/db/src/queries/card-function-eval.ts` |
| Manual ground-truth seed | `packages/db/src/seed/card-functions-manual.ts` |
| Domain glossary | `CONTEXT.md` ("Pokémon TCG terms") |
