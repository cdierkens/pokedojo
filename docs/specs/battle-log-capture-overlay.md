# Battle-log Capture Overlay (Capture Tab + Continue Shield)

> **Status:** Implemented (plan Tasks 1–14 + review fixes); live-game verification (Task 15) pending
> **Plan:** `.agents/plans/feat-capture-overlay.md`
> **ADR:** `docs/adr/0013-battle-log-capture-overlay-no-automation.md`
> **Glossary:** **Capture tab**, **Continue shield**, **Battle-log capture** in `CONTEXT.md`

## Problem

Players miss battle logs because PTCG Live only exposes a log through its Export button on the
results screen, and clicking Continue discards it. The current app (`apps/battle-log-capture`)
fixes this with an auto-pilot (`src-tauri/src/engine.rs`) that OCRs the screen and clicks
Battle Log → Export → Confirm → Continue via `enigo`, polling the clipboard throughout. It is
fragile (timing races, Export-icon calibration, Accessibility permission) and automates the
game, which the Pokémon Terms of Use §3(iii) forbids.

## Decision Summary

- **Player-driven.** The player clicks Export in-game and pastes into the **capture tab**. The
  app never sends input to the game and never polls the clipboard.
- **Forcing function.** On the results screen, a **Continue shield** covers Continue until a
  battle log is saved or the player dismisses it (see the stale-paste limitation below).
- **Read-only detection.** The existing results-screen OCR is kept *only* to raise/lower the
  shield and move the tab. Screen Recording is the only permission.
- **Local save in v1.** Submit validates and writes the log via the existing `FsLogStore`.
  The submit path is a port so upload can be added later without UI changes.

## Removed

- All click paths in `engine.rs` (`click_at`, `relative_click`, `finish_capture`'s Continue
  click, the Confirm/Close handling) and the `enigo` dependency + `platform/input.rs`.
- The passive `capture_clipboard` poll and `platform/clipboard.rs` (`arboard`).
- Discover mode (`mode.rs`, `run_discover`, `calibration.rs`, `template.rs`, Export-icon
  regions in `buttons.rs`) and its UI.
- Capture states for the click sequence (`LogTabDetected` … `CloseDetected`,
  `ExportPressed`, `ConfirmPressed`, `AwaitingNextMatch`) in `state.rs`.

Kept: `XcapWindowProvider`, the frame capturer, OCR (`platform/ocr.rs`), `coords.rs`,
`battle_log_needles`/`continue_needles`/`battle_log_region`/`drawer_title_region`,
`gate::looks_like_battle_log`, `SeenHashes` dedupe, `FsLogStore`, the logs browser.

## Behaviour

### Overlay state machine (pure, in `overlay_state.rs`)

```
Stopped ──Started──▶ NoWindow
(any but Stopped) ──PermissionDenied──▶ PermissionRequired
PermissionRequired | NoWindow ──WindowFound──▶ InMatch
PermissionRequired | InMatch | Results ──WindowLost──▶ NoWindow
InMatch ──ResultsDetected──▶ Results { Up, continue_rect: None }
Results { s, _ } ──ContinueLocated(r)──▶ Results { s, Some(r) }
Results { Up | Dismissed } ──LogSaved──▶ Results { Saved }
Results { Up } ──Dismissed──▶ Results { Dismissed }
Results ──ResultsGone──▶ InMatch
(any) ──Stopped──▶ Stopped
```

Every other (state, event) pair is a no-op. Display names (status events and
`get_capture_state`): `Stopped`, `PermissionRequired`, `NoWindow`, `InMatch`, `Results`,
`Saved`, `Dismissed`.

| State | Capture tab | Continue shield |
|---|---|---|
| Stopped / PermissionRequired / NoWindow | hidden | hidden |
| InMatch | `Corner` | hidden |
| Results { Up } | `Center` | shown once `continue_rect` is located |
| Results { Dismissed } | `Center` | hidden |
| Results { Saved } | `CenterTucked` | hidden |

### Detection (engine loop, read-only)

OCR sits behind a `ResultsProbe` port (`detection.rs`) so the engine is testable with fakes.

- Poll every 120ms while a game window exists; 1s otherwise; 5s while permission is missing.
- **Results appear** only when the results-screen Battle Log tab is found (`battle_log_region`
  crop; every 15th poll a full-frame sweep filtered by `is_results_screen_tab`).
- **Results stay present** while the tab *or* the Battle Log drawer title
  (`drawer_title_region`) is visible. The drawer alone never makes results appear — it can
  also be opened mid-match — but it keeps them present, because opening the drawer to Export
  can hide the results-screen tab.
- **Results gone** = neither signal for 3 consecutive polls.
- **Continue location**: while `Results { Up, None }`, every 4th poll runs full-frame OCR for
  `continue_needles()`; the first match becomes a **window-local** shield rect (frame px →
  points, padded, enforced minimum size, centered on the label), so it follows window moves.

### Capture tab

- Frameless, transparent, always-on-top webview window `capture-tab`, sized to its content and
  resized on expand/collapse (`set_tab_expanded`) so it never covers more of the game than it
  shows.
  - **Corner:** bottom-right of the game window, inset 12pt.
  - **Center:** bottom-center, inset 12pt; collapsed it sits below `battle_log_region` (y > 0.86
    of the window), and expanded it sits above it (bottom edge 12pt above y = 0.76, clamped to
    the window top), so it never covers the results-screen Battle Log tab. The same applies
    when the tucked tab is expanded.
  - **CenterTucked:** a sliver flush with the bottom edge.
- Collapsed: a labelled tab ("Save battle log"; a bare positive-tone sliver when tucked). Click
  → expands to `Field` + `Textarea` + Save + Close.
- Save → `Button isLoading` → `submit_battle_log`:
  - blank → inline field error, no call.
  - not a battle log (`looks_like_battle_log`) → inline field error, stays expanded.
  - duplicate (`SeenHashes`, by trimmed text) → success only if this match is already `Saved`;
    otherwise an inline "already saved — export this match's log" error and the shield stays
    up (a stale clipboard from the previous match must not drop it).
  - saved → collapse; engine receives `LogSaved` (shield lowers, tab tucks).
  - **Known limitation:** any *unseen* valid battle log (e.g. an older match never saved this
    session) is accepted and drops the shield. There is no read-only way to tie a pasted log to
    the current match.
  - store failure → inline field error with the message, stays expanded.
- Close or Esc **only collapses the tab**. It never dismisses the shield (the player may close
  the tab to go click Export).

### Continue shield

- Opaque window `continue-shield` over the Continue button (macOS passes clicks through
  transparent pixels, so it must be opaque). Text "Save your battle log first" plus a **Skip**
  button → `dismiss_shield` → `Dismissed` (the escape hatch).
- Minimum size 240×44pt, centered on the located Continue label; padding 16×10pt.

### Window anchoring

- The engine re-reads game window bounds every poll and calls the presenter only when the
  (window bounds, anchor/rect) pair changes. Overlays hide when the game window is not found.
- Both overlay windows: `decorations(false)`, `transparent(true)`, `always_on_top(true)`,
  `skip_taskbar(true)`, `shadow(false)`, `resizable(false)`, `focused(false)`,
  `accept_first_mouse(true)`, `visible_on_all_workspaces(true)`, created hidden; the tab is
  focusable (it takes ⌘V), the shield is `focusable(false)`. Requires the `macos-private-api`
  tauri feature and `app.macOSPrivateApi: true`.
- Showing an overlay is one main-thread AppKit call that the presenter waits on: level
  `NSStatusWindowLevel`, collection behaviour `CanJoinAllSpaces | FullScreenAuxiliary` (floats
  over a fullscreen game), then `orderFrontRegardless` (never `makeKeyAndOrderFront`, so the
  game keeps focus). A failure returns an `OverlayError`, so the engine retries and surfaces it.

## Interfaces

Errors derive `thiserror::Error` (new dependency; the crate uses `String` errors today).

```rust
// overlay_geometry.rs
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScreenRect { pub x: f64, pub y: f64, pub width: f64, pub height: f64 }
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TabAnchor { Corner, Center, CenterTucked }
pub fn tab_rect(game: &WindowInfo, anchor: TabAnchor, expanded: bool) -> ScreenRect;
/// Window-local shield rect for an OCR'd Continue label.
pub fn shield_rect(game: &WindowInfo, frame: &Frame, m: &TextMatch) -> ScreenRect;
pub fn to_screen(game: &WindowInfo, local: ScreenRect) -> ScreenRect;

// overlay_state.rs
pub enum ShieldStatus { Up, Saved, Dismissed }
pub enum OverlayState {
    Stopped, PermissionRequired, NoWindow, InMatch,
    Results { shield: ShieldStatus, continue_rect: Option<ScreenRect> },
}
pub enum OverlayEvent {
    Started, Stopped, PermissionDenied, WindowFound, WindowLost,
    ResultsDetected, ContinueLocated(ScreenRect), ResultsGone, LogSaved, Dismissed,
}
pub fn transition(state: OverlayState, event: OverlayEvent) -> OverlayState;
impl OverlayState {
    pub fn tab_anchor(&self) -> Option<TabAnchor>;
    pub fn shield_rect(&self) -> Option<ScreenRect>;
    pub fn name(&self) -> &'static str;
}

// detection.rs
pub enum ResultsChange { Appeared, Gone, Unchanged }
pub struct ResultsTracker { /* present, clear_polls */ }
impl ResultsTracker {
    pub fn observe(&mut self, tab_visible: bool, drawer_open: bool) -> ResultsChange;
    pub fn is_present(&self) -> bool;
    pub fn reset(&mut self);
}
pub trait ResultsProbe {
    fn tab_visible(&self, frame: &Frame, full_sweep: bool) -> bool;
    fn drawer_open(&self, frame: &Frame) -> bool;
    fn find_continue(&self, frame: &Frame) -> Option<TextMatch>;
}
pub struct OcrResultsProbe<T: TextRecognizer>;

// ports.rs
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum OverlayError {
    #[error("overlay window `{label}` is unavailable")]
    WindowUnavailable { label: &'static str },
    #[error("overlay window `{label}` failed: {reason}")]
    Window { label: &'static str, reason: String },
}
pub trait OverlayPresenter: Send + Sync {
    fn show_tab(&self, game: &WindowInfo, anchor: TabAnchor) -> Result<(), OverlayError>;
    fn set_tab_expanded(&self, expanded: bool) -> Result<(), OverlayError>;
    fn hide_tab(&self) -> Result<(), OverlayError>;
    fn show_shield(&self, game: &WindowInfo, local: ScreenRect) -> Result<(), OverlayError>;
    fn hide_shield(&self) -> Result<(), OverlayError>;
}

// sink.rs
#[derive(Serialize)] #[serde(tag = "kind", rename_all = "camelCase")]
pub enum SubmitOutcome { Saved { path: String }, AlreadySaved }
#[derive(thiserror::Error)] // serialized to the UI as its display string
pub enum SubmitError { NotABattleLog, Store(String) }
pub trait LogSink: Send + Sync {
    fn submit(&self, text: &str) -> Result<SubmitOutcome, SubmitError>;
}
pub struct StoreLogSink<S: LogStore>;

// commands.rs
#[tauri::command] fn submit_battle_log(text: String) -> Result<SubmitOutcome, SubmitError>;
#[tauri::command] fn dismiss_shield();
#[tauri::command] fn set_tab_expanded(expanded: bool) -> Result<(), String>;
```

Engine → UI events: `capture-status` (existing, main window) and `overlay://state`
(`{ state: <display name> }`, overlay windows). UI → engine: `LogSaved` / `Dismissed` over an
`mpsc` channel drained at the top of each poll.

UI (`apps/battle-log-capture/ui`): `main.tsx` renders by window label — `main` → `App`,
`capture-tab` → `CaptureTab`, `continue-shield` → `ContinueShield` (overlay windows get a
transparent body). The tab's interaction state is a pure reducer (`lib/capture-tab.ts`, vitest);
components compose `@pokedojo/ui` primitives (`Button isLoading`, `Field`, `Textarea`, `Callout`)
per `docs/agents/ui-guidelines.md`.

## Error Handling

- Overlay window failures (`OverlayError`) are logged once per distinct error and surfaced in
  the main window's `StatusPanel` history as "Overlay window error — <reason>" (then "Overlay
  windows recovered"); detection keeps running.
- The main window's logs browser refreshes when the overlay state becomes `Saved`.
- Closing the main window exits the app (hidden overlay windows would otherwise keep it alive).
- While Continue is unlocated, full-frame Continue OCR runs every 4th poll, not every poll.
- Screen Recording not granted → main window shows the existing permission prompt; overlays
  stay hidden (no detection, so no shield).
- OCR miss → no shield; the corner tab is still always available, so a log can be pasted.

## Testing

- `overlay_state::transition` — every documented transition plus no-op pairs.
- `ResultsTracker` — the drawer alone never raises results but keeps them present.
- `OcrResultsProbe` — region hit, full-sweep drawer-tab rejection, Continue lookup.
- `tab_rect` / `shield_rect` — Retina (2x) and 1x, window origin offsets, minimum shield size,
  collapsed center tab below `battle_log_region`.
- `StoreLogSink` — not-a-log, duplicate, save failure, success (fake `LogStore`).
- `EngineCtx::poll` with fake `WindowProvider`/`FrameCapturer`/`ResultsProbe`/`OverlayPresenter`:
  results appear → center tab + shield; drawer open → shield stays; save → shield down + tuck;
  results gone → corner; window lost → all hidden; no redundant presenter calls.
- UI: `tabReducer` transitions (vitest).
- Manual: measure anchors against a live results screen; windowed + fullscreen game,
  multi-monitor, window moved mid-match, ⌘V paste into the tab.

## Out of Scope (v1)

- Uploading to the Workshop (needs desktop auth, a deck picker, and an API).
- Windows support.
- Wire capture (research only; see `docs/research/ptcgl-battle-data-capture.md`).
