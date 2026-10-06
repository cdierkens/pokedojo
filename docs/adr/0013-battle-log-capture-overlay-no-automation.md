# Battle-log capture: player-driven overlay, no game automation

**Status:** accepted · amends `0012-battle-log-capture-clipboard-pipeline.md`

The capture app's auto-pilot (OCR → click Battle Log → Export → Confirm → Continue via
`enigo`, plus continuous clipboard polling) is removed. It was fragile — timing races,
calibration, and Accessibility permission — and it automates operation within PTCG Live,
which the Pokémon Terms of Use §3(iii) forbids for unauthorized third-party software
(https://www.pokemon.com/us/legal/terms-of-use; §1(iv) names PTCGL explicitly). Instead,
the player exports the log themselves and pastes it into a **capture tab** anchored to the
game window; a **Continue shield**, raised by read-only detection of the results screen,
covers Continue until a battle log is saved or the player dismisses it. The app reads pixels but
never sends input to the game. This replaces 0012's "passive pasteboard listener" hardening
item: an explicit paste is simpler and needs no clipboard polling.

## Considered Options

- **Keep the auto-pilot as an opt-in setting** — rejected: two flows to maintain, and the
  ToS-problematic automation would still ship.
- **No detection, tab only** — rejected: a reminder without a forcing function doesn't fix
  missed logs.
