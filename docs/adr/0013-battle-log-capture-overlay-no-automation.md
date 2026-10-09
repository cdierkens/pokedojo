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

## Amendment (2026-10-07): opt-in clipboard auto-save

Clipboard reading returns, narrowly: an **opt-in** setting (off by default) lets the app save the
log the player just exported. It reads clipboard contents only when the change count moves
*after* the results screen appeared, while the game is focused; skips concealed/transient
(password-manager) content; and never logs text. Each auto-save offers Undo. This is still
player-driven — the player clicks Export; the app sends no input to the game — so the ToU
reasoning above stands. It differs from 0012's always-on pasteboard listener in scope (results
screen only), default (off), and in tying a log to the current match (a stale clipboard is never
saved). Explicit paste remains the default path.

## Amendment (2026-10-09): observing input is not synthesizing it

The boundary this ADR draws is **sending** input to the game, not **reading** it. The removed
auto-pilot violated it by synthesizing clicks (`enigo`) that acted inside PTCG Live. Polling the
mouse to shape our own overlay does not: nothing is posted to the event tap, and the game receives
every click exactly as it would with the app closed.

So the capture drawer may collapse when the player clicks outside it, by polling
`CGEventSourceButtonState` and `CGEvent::location` on a ~12 ms thread that runs **only while the
drawer is expanded** — outside that window the app observes nothing, anywhere. Verified ungated on
macOS 26.6.2: no Input Monitoring and no Accessibility grant is required, which `CGEventTap` would
have needed. That matters beyond convenience — a second OS prompt is the friction this ADR already
cites for deleting the auto-pilot, and the app's permission footprint should stay at one (Screen
Recording).

A click-outside dismiss is suppressed while the Continue shield is up, because clicking in the game
is also the skip gesture and the shield is a deliberate forcing function — see the rejection of "no
detection, tab only" above.

**Consider rejecting if:** the sampler is ever widened to run while the drawer is collapsed, or to
observe clicks for any purpose beyond dismissing our own overlay. At that point it is surveillance
of the player's input rather than a UI affordance, and the ToU reasoning above starts to apply.

**Spec:** `docs/specs/2026-10-09-drawer-click-dismiss.md`
