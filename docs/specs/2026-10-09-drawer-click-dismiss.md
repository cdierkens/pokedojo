# Drawer Click-Outside Dismiss — Battle Log Capture

**Date:** 2026-10-09 · **Status:** Approved · **Scope:** `apps/battle-log-capture` (Rust backend + React overlay)
**ADR:** amends `0013-battle-log-capture-overlay-no-automation.md`

## PRD

### Problem

The capture drawer stays expanded until the player presses `Escape` or clicks the
close button (`CaptureDrawer.tsx:76-81`, `:123`). Mid-match that leaves a
full-height panel down the left edge of the board (`overlay_geometry.rs:28-37`)
while the player is trying to play. Reaching for the board does not dismiss it,
so the panel stays over the cards until they remember it is there.

### Feature

While the drawer is expanded, a left-click outside it collapses it back to the
handle. Suppressed while the Continue shield is up.

### Non-goals

- **No synthesized input, ever.** This observes the mouse; it never sends a
  click or key to the game (ADR 0013).
- **No `CGEventTap`.** No Input Monitoring or Accessibility permission.
- **Right-click and middle-click are not interpreted.** Right-click is a game
  gesture in PTCG Live.
- **No auto-close while the Continue shield is up.** That prompt is a forcing
  function (ADR 0013); a click in the game is also the skip gesture.
- **No setting.** Always on. It records nothing and reads nothing while the
  drawer is shut.
- **Not window-blur based.** Blur is a proxy that cannot tell a click in the
  game from alt-tabbing away; the player asked for click detection.
- **No click handling while the drawer is collapsed** — there is nothing to
  dismiss.

## Evidence

`examples/probe_click.rs` polls `CGEventSourceButtonState` and `CGEvent::location`
every 10 ms for 20 s on macOS 26.6.2 (25G83):

```
  t=15.40s  DOWN   cursor=Some(CGPoint { x: 142.33, y: 317.06 })
  t=15.50s  UP     cursor=Some(CGPoint { x: 142.33, y: 317.06 })
VERDICT: button state is readable WITHOUT any extra permission.
```

Neither the shell nor the probe binary holds an Input Monitoring or
Accessibility grant, so **`CGEventSourceButtonState` is an ungated read**.
`objc2-core-graphics` already enables the `CGEventSource` / `CGEventTypes`
features by default, so **no dependency change is needed**.

The probe also produced the design's binding constraint: at 10 ms it still took
**two ticks to see a ~100 ms press**. Sampling theory says a state that is on for
less than the sampling interval is invisible. The engine's real poll period is
50 ms sleep + ~33-70 ms OCR + capture ≈ **100-120 ms**, and a typical click is
down for ~60-120 ms. Reusing the OCR loop would therefore dismiss the drawer at
random.

## Architecture decisions

1. **`CGEventSourceButtonState` polling, not `CGEventTap`.** Verified ungated
   above. An event tap would observe every click machine-wide and require a
   second OS permission — the exact friction ADR 0013 cites for deleting the
   auto-pilot.
2. **A dedicated sampler thread, not the engine poll.** ~12 ms, decoupled from
   OCR. Each tick is two CoreGraphics reads (microseconds, no Vision, no frame
   capture) against a ~100 ms OCR poll.
3. **The sampler runs only while the drawer is expanded.** Outside that window it
   observes nothing at all, anywhere on the machine. This is what removes the
   need for a setting.
4. **The UI keeps ownership of `open`.** It is already React state, already
   knows the shield state via `isResultsState`, and already owns three close
   paths. Rust emits an event; the UI applies the shield guard and calls the
   existing `setOpen(false)`.
5. **Shield guard lives in the UI**, where the guard's subject (`state`) already
   is, rather than duplicating shield state in Rust.
6. **A ~250 ms cooldown after the drawer opens**, so the click that opened it
   cannot immediately close it.
7. **Left button only.**
8. **Cursor coordinates are global display points, top-left origin** — the same
   space `drawer_rect` returns (`overlay_geometry.rs:9-10`). No Retina division
   is needed, unlike the shield path which must call `frame_to_point_scale`.
   Coordinates can be negative on displays left of or above the primary; the
   comparison is plain float and handles that, but it is called out because
   `CGEvent` (top-left) is not `NSEvent.mouseLocation` (bottom-left).

## Modules

### 1. `src/click.rs` (new, pure) — the decision, unit-testable

No side effects; takes `now_ms` so time is injected rather than read.

```rust
/// Whether `point` falls outside `rect`. Points on the boundary count as inside,
/// so a click on the drawer's own edge never dismisses it.
pub fn outside_drawer(point: Point, rect: ScreenRect) -> bool;

/// How long after the drawer expands before an outside click may dismiss it.
pub const OPEN_COOLDOWN_MS: u64 = 250;

/// Debounces raw button transitions into "a click landed outside the drawer".
#[derive(Debug, Default)]
pub struct ClickTracker {
    down: bool,
    opened_at_ms: Option<u64>,
    last_click_ms: Option<u64>,
}

impl ClickTracker {
    pub fn observe(
        &mut self,
        now_ms: u64,
        button_down: bool,
        point: Point,
        rect: ScreenRect,
        shield_up: bool,
    ) -> bool;
    /// Call when the drawer expands or collapses.
    pub fn set_open(&mut self, open: bool, now_ms: u64);
}
```

`observe` returns `true` exactly once per qualifying click — on the `false →
true` button edge, when the point is outside the rect, `now_ms` is past
`OPEN_COOLDOWN_MS` since open, and `shield_up` is false. Dragging (down held
across the boundary) does not re-fire, because only the rising edge counts.

### 2. `src/platform/input.rs` (new) — the port

```rust
pub trait InputProbe {
    /// Whether the left mouse button is currently held.
    fn button_down(&self) -> bool;
    /// Cursor position in global display points, top-left origin.
    fn cursor(&self) -> Option<Point>;
}
```

`CoreGraphicsInputProbe` wraps `CGEventSourceButtonState(..HIDSystemState,
..Left)` and `CGEvent::location`. Non-macOS: a stub returning `false` / `None`,
mirroring `VisionTextRecognizer` and `ScreenRecordingAccess`.

### 3. `src/ports.rs` — two accessor methods on `OverlayPresenter`

```rust
/// Whether the capture drawer is expanded (vs. the collapsed handle).
fn drawer_is_open(&self) -> bool;
/// The drawer's current screen rect, or `None` when it is not placed.
fn drawer_rect(&self) -> Option<ScreenRect>;
```

Both are trivial accessors over state `TauriOverlayPresenter` already holds
(`open`, `drawer_game` — `overlay.rs:14-16`). Every implementation must be
updated: `TauriOverlayPresenter`, plus the test fakes in `engine.rs`
(`RecordingPresenter` and any other `OverlayPresenter` impl).

### 4. `src/engine.rs` — the sampler thread

Spawned from `run`, alongside the existing engine thread. Loop: if
`!presenter.drawer_is_open()`, sleep `POLL_IDLE_MS` and skip — observe nothing.
Otherwise poll the probe, and on a rising button edge evaluate the click against
`presenter.drawer_rect()` and `ctx.state` (shield up = `OverlayState::Results {
shield: ShieldStatus::Up, .. }`). On a qualifying click,
`app.emit(DRAWER_DISMISS_EVENT, ())`.

New constant `DRAWER_DISMISS_EVENT: &str = "drawer://dismiss"`, alongside
`CAPTURE_STATUS_EVENT` / `OVERLAY_STATE_EVENT`.

### 5. `ui/src/overlay/CaptureDrawer.tsx` — apply the guard

Listen for `drawer://dismiss`; `if (isResultsState(state) && shield up) return;`
else `setOpen(false)` — the same call the close button and `Escape` already make.
The shield-up test reuses the existing `isResultsState` helper rather than
adding a new one.

## Tasks

| # | Task | Verify |
|---|---|---|
| 1 | `click.rs` with tests: rising-edge only, drag does not re-fire, boundary counts as inside, cooldown suppresses the opening click, shield suppresses | `cargo test click` |
| 2 | `InputProbe` trait + CoreGraphics impl + non-macOS stub | `cargo test`, `cargo build` |
| 3 | `ports.rs` accessors + update every `OverlayPresenter` impl including fakes | `cargo test` |
| 4 | Sampler thread in `engine.rs`, gated on `drawer_is_open` | `cargo test` |
| 5 | UI listener with the shield guard | `pnpm --filter battle-log-capture-ui test`, `typecheck` |
| 6 | Amend ADR 0013; add CONTEXT.md term | — |
| 7 | Manual: open the drawer mid-match, click the board, confirm collapse; confirm no collapse while the shield is up | live pass |

## Verification

- `cargo test` — new `click` tests plus the existing suite.
- `pnpm --filter battle-log-capture-ui test && typecheck`.
- **Live pass (required).** No unit test can prove the sampler observes a real
  click in the real app; the probe proved the API works, not that the wiring
  does. Confirm: drawer expands, click the board, drawer collapses; repeat on
  the results screen and confirm it does **not** collapse while the shield is up.

## Risks

- **Multi-monitor with mixed DPI.** Cursor points come from the display space;
  `drawer_rect` comes from `xcap` window geometry. These agree on a uniform
  single-display setup. On a mixed-DPI multi-display setup they could disagree,
  and the failure mode is the drawer closing when you click inside it. Verify on
  such a setup if one is in use; otherwise note it as unverified.
- **Second monitor click.** A click on another display is outside the rect and
  will dismiss. Probably desirable, but it is a behaviour to confirm.
- **The sampler is a new thread.** It must not hold a lock the main thread needs
  while polling, and must exit when the app quits.
