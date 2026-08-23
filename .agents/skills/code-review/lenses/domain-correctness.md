# Lens — domain-correctness

Reviews Pokémon TCG domain claims against the source of truth. Fires when the diff
touches cards, rules, legality, or gameplay.

## When to fire

Card names/effects, the card search/classifier, deck checker/auditor, scenario player,
kata content, glossary, legality, or the gameplay taxonomy.

## Prompt

Read `docs/agents/domain-grounding.md`. Then, for every card or mechanic the diff references:

- [ ] **Card facts verified** — every card's text/effect/damage/ability was fetched from
      the registry (`pnpm ops cards <name>` or `--id`), not from memory/training data.
- [ ] **Game rules correct** — "place damage counters" vs "deal damage"; Weakness/Resistance
      on dealt damage only; retreat ≠ switch; special conditions via effects, not damage.
- [ ] **Legality/errata correct** — Standard = name-based H-on; reprint legality respected;
      function matches the current (H-on) print's text, not an old printing's.
- [ ] **Taxonomy distinct** — `gust` (opponent switch) is never conflated with `snipe`/`spread`
      (bench damage) or `pivot` (own switch).

If a domain claim cannot be verified against the registry, flag it **Critical** — a
card/rule fact asserted from memory is the top source of shipped-invalid code in this repo.
