# Battle-log capture: player-driven overlay, no game automation

> **Moved (2026-10-12):** the capture app now lives in [cdierkens/ptcgl-battle-log-capture](https://github.com/cdierkens/ptcgl-battle-log-capture). This document is history; that repo's specs and ADRs are current.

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

## Amendment (2026-10-07): opt-in clipboard auto-save

Clipboard reading returns, narrowly: an **opt-in** setting (off by default) lets the app save the
log the player just exported. It reads clipboard contents only when the change count moves
*after* the results screen appeared, while the game is focused; skips concealed/transient
(password-manager) content; and never logs text. Each auto-save offers Undo. This is still
player-driven — the player clicks Export; the app sends no input to the game — so the ToU
reasoning above stands. It differs from 0012's always-on pasteboard listener in scope (results
screen only), default (off), and in tying a log to the current match (a stale clipboard is never
saved). Explicit paste remains the default path.
