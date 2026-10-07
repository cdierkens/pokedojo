# Battle-log Capture Overlay (Capture Drawer + Continue Shield)

> **Status:** Revision 2 (live-test feedback, 2026-10-06): tab → bottom-left capture drawer
> holding the whole UI, shown only while the game is active; detection latency fixes.
> Revision 1 implemented (plan Tasks 1–14 + review fixes).
> **Plan:** `.agents/plans/feat-capture-overlay.md`
> **ADR:** `docs/adr/0013-battle-log-capture-overlay-no-automation.md`
> **Glossary:** **Capture drawer**, **Continue shield**, **Battle-log capture** in `CONTEXT.md`

## Problem

Players miss battle logs because PTCG Live only exposes a log through its Export button on the
results screen, and clicking Continue discards it. The current app (`apps/battle-log-capture`)
fixes this with an auto-pilot (`src-tauri/src/engine.rs`) that OCRs the screen and clicks
Battle Log → Export → Confirm → Continue via `enigo`, polling the clipboard throughout. It is
fragile (timing races, Export-icon calibration, Accessibility permission) and automates the
game, which the Pokémon Terms of Use §3(iii) forbids.

## Decision Summary

- **Player-driven.** The player clicks Export in-game and pastes into the **capture drawer**.
  The app never sends input to the game and never polls the clipboard.
- **One UI, two hosts.** The drawer slides out from the bottom-left of the game window and holds
  the whole app (paste box, start/stop, status, logs, settings). The main window renders the same
  UI, is hidden at launch, and opens from the Dock icon.
- **Only over the active game.** Drawer and shield show only while PTCGL is the active app (or
  our own overlay is, having come from the game).
- **Forcing function.** On the results screen, a **Continue shield** covers Continue until a
  battle log is saved or the player dismisses it (see the stale-paste limitation below).
- **Read-only detection.** The existing results-screen OCR is kept *only* to raise/lower the
  shield and auto-open the drawer. Screen Recording is the only permission.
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

| State | Drawer handle | Continue shield |
|---|---|---|
| Stopped / PermissionRequired / NoWindow | hidden | hidden |
| InMatch | shown | hidden |
| Results { Up } | shown; drawer auto-opens once on entry | shown once `continue_rect` is located |
| Results { Dismissed } / Results { Saved } | shown | hidden |

Every "shown" above additionally requires **game focus** (see Visibility).

### Visibility (game focus)

- The engine reads the active application's process id each poll via
  `NSWorkspace.activeApplication` (real-time from a background thread; `frontmostApplication`
  goes stale off the main run loop) and compares it with the game window's pid and our own pid.
- Pure `FocusTracker` (`focus.rs`): overlays are visible when the active pid is the game's, or is
  ours *and* the last non-us active pid was the game's (so clicking into the drawer to paste
  keeps it up). Any other active app hides the handle, drawer, and shield. Detection keeps
  running while hidden. If the OS doesn't report the game's pid, the tracker fails open
  (overlays show regardless of focus) and the engine logs a warning once.
- No new permission: the active app's pid needs none.

### Detection (engine loop, read-only)

OCR sits behind a `ResultsProbe` port (`detection.rs`) so the engine is testable with fakes.

- Poll every **50ms** while a game window exists; 1s otherwise; 5s while permission is missing.
  Each poll enumerates windows **once**: a single `XcapGame` both finds the game window and
  captures it from the cached handle.
- **Results appear** only when the results-screen Battle Log tab is found (`battle_log_region`
  crop; every 15th poll a full-frame sweep filtered by `is_results_screen_tab`).
- **Render first.** On the poll where results appear, the engine renders immediately and returns;
  the Continue lookup starts on the next poll, so OCR never delays the drawer opening.
- **Results stay present** while the tab *or* the Battle Log drawer title
  (`drawer_title_region`) is visible. The drawer alone never makes results appear — it can
  also be opened mid-match — but it keeps them present, because opening the drawer to Export
  can hide the results-screen tab.
- **Results gone** = neither signal for 3 consecutive polls.
- **Continue location**: while `Results { Up, None }`, every poll OCRs only `continue_region`
  (window fractions x 0.40–0.60, y 0.90–1.00; measured live: label at x 0.470–0.531,
  y 0.939–0.961) and maps the match back to frame coordinates; it becomes a **window-local**
  shield rect (frame px → points, padded, minimum size, centered on the label).
- Measured cost per poll (release, 2560×1496 Retina): find ~25ms, capture ~40ms, region OCR
  ~40ms. Debug builds are ~4× slower on capture and ~8× on full-frame OCR — test with release.

### Capture drawer

- Frameless, transparent, always-on-top webview window `capture-drawer`, sized to what it shows
  (a transparent webview still swallows clicks): the **handle** when closed, the **drawer** when
  open (`set_drawer_open`).
  - **Handle:** 140×32pt at the game window's bottom-left, inset 12pt.
  - **Drawer:** flush with the game window's left edge, full window height,
    width `min(380pt, 40% of the window width)`.
  - Open: the window grows to the drawer rect, then the panel slides in from the left (CSS
    transform, 200ms). Close: slide out, then shrink to the handle.
- Contents (same `App` as the main window): the paste box on top, then start/stop, status,
  logs, settings; a Close button in the drawer header. Esc closes it.
- **Auto-open:** on entering `Results`, the drawer opens to the paste box once, without taking
  focus (the player clicks the box, then ⌘V). If they close it while the shield is up it stays
  closed until the next results screen. It closes after a save, and on leaving the results
  screen (e.g. after Skip → Continue) so it never covers the next match.
- Paste box behaviour (unchanged from revision 1):
  - blank → inline field error, no call.
  - not a battle log (`looks_like_battle_log`) → inline field error.
  - duplicate (`SeenHashes`, by trimmed text) → success only if this match is already `Saved`;
    otherwise an inline "already saved — export this match's log" error and the shield stays up.
  - saved → engine receives `LogSaved` (shield lowers), drawer closes, handle shows a saved tone.
  - **Known limitation:** any *unseen* valid battle log (e.g. an older match never saved this
    session) is accepted and drops the shield. There is no read-only way to tie a pasted log to
    the current match.
  - store failure → inline field error with the message.
- Closing the drawer never dismisses the shield (the player may close it to go click Export).

### Continue shield

- Opaque window `continue-shield` over the Continue button (macOS passes clicks through
  transparent pixels, so it must be opaque). Text "Save your battle log first" plus a **Skip**
  button → `dismiss_shield` → `Dismissed` (the escape hatch).
- Minimum size 240×44pt, centered on the located Continue label; padding 16×10pt.

### Main window

- Renders the same `App`. Hidden at launch (`visible: false`), except when Screen Recording is
  not yet granted (it must explain the permission). Clicking the Dock icon (`RunEvent::Reopen`)
  shows it. Closing it **hides** it; the app quits from ⌘Q / the Dock.

### Window anchoring

- The engine re-reads game window bounds every poll and calls the presenter only when the
  (window bounds, visibility, rect) pair changes. Overlays hide when the game window is not
  found or not focused.
- Both overlay windows: `decorations(false)`, `transparent(true)`, `always_on_top(true)`,
  `skip_taskbar(true)`, `shadow(false)`, `resizable(false)`, `focused(false)`,
  `accept_first_mouse(true)`, `visible_on_all_workspaces(true)`, created hidden; the drawer is
  focusable (it takes ⌘V), the shield is `focusable(false)`. Requires the `macos-private-api`
  tauri feature and `app.macOSPrivateApi: true`.
- Showing an overlay is one main-thread AppKit call that the presenter waits on: level
  `NSStatusWindowLevel`, collection behaviour `CanJoinAllSpaces | FullScreenAuxiliary` (floats
  over a fullscreen game), then `orderFrontRegardless` (never `makeKeyAndOrderFront`, so the
  game keeps focus). A failure returns an `OverlayError`, so the engine retries and surfaces it.

## Interfaces

Errors derive `thiserror::Error`. `WindowInfo` gains `pid: Option<u32>` (the game process, for focus).

```rust
// overlay_geometry.rs
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScreenRect { pub x: f64, pub y: f64, pub width: f64, pub height: f64 }
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
/// Handle at bottom-left when closed; full-height left-edge drawer when open.
pub fn drawer_rect(game: &WindowInfo, open: bool) -> ScreenRect;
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
    pub fn drawer_visible(&self) -> bool;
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
pub struct OcrResultsProbe<T: TextRecognizer>; // find_continue OCRs only continue_region

// focus.rs
pub trait FocusProbe { fn active_pid(&self) -> Option<u32>; }
pub struct FocusTracker { /* last_external: Option<u32> */ }
impl FocusTracker {
    /// Visible when the game is active, or we are and the game was active before us.
    pub fn observe(&mut self, active: Option<u32>, game_pid: Option<u32>, own_pid: u32) -> bool;
}

// ports.rs
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum OverlayError {
    #[error("overlay window `{label}` is unavailable")]
    WindowUnavailable { label: &'static str },
    #[error("overlay window `{label}` failed: {reason}")]
    Window { label: &'static str, reason: String },
}
pub trait OverlayPresenter: Send + Sync {
    fn show_drawer(&self, game: &WindowInfo) -> Result<(), OverlayError>;
    fn set_drawer_open(&self, open: bool) -> Result<(), OverlayError>;
    fn hide_drawer(&self) -> Result<(), OverlayError>;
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
#[tauri::command] fn set_drawer_open(open: bool) -> Result<(), String>;
```

Engine → UI events: `capture-status` (existing, main window) and `overlay://state`
(`{ state: <display name> }`, overlay windows). UI → engine: `LogSaved` / `Dismissed` over an
`mpsc` channel drained at the top of each poll.

UI (`apps/battle-log-capture/ui`): `main.tsx` renders by window label — `main` → `App`,
`capture-drawer` → `CaptureDrawer` (handle + sliding panel around `App`), `continue-shield` →
`ContinueShield` (overlay windows get a transparent body). `App` gains the `PasteBox` on top.
The paste/drawer interaction state is a pure reducer (`lib/capture-drawer.ts`, vitest);
components compose `@pokedojo/ui` primitives (`Button isLoading`, `Field`, `Textarea`, `Callout`)
per `docs/agents/ui-guidelines.md`.

## Error Handling

- Overlay window failures (`OverlayError`) are logged once per distinct error and surfaced in
  the main window's `StatusPanel` history as "Overlay window error — <reason>" (then "Overlay
  windows recovered"); detection keeps running.
- The main window's logs browser refreshes when the overlay state becomes `Saved`.
- Closing the main window hides it; ⌘Q / Dock quits.
- Screen Recording not granted → the main window is shown at launch with the existing
  permission prompt; overlays stay hidden (no detection, so no shield).
- OCR miss → no shield and no auto-open; the bottom-left handle is still available, so a log can
  be pasted.

## Testing

- `overlay_state::transition` — every documented transition plus no-op pairs.
- `ResultsTracker` — the drawer alone never raises results but keeps them present.
- `OcrResultsProbe` — region hit, full-sweep drawer-tab rejection, Continue lookup.
- `drawer_rect` / `shield_rect` — handle at bottom-left inset, drawer full-height with the
  width cap, Retina (2x) and 1x, window origin offsets, minimum shield size.
- `FocusTracker` — game active, us active after the game, us active after another app, other app.
- `OcrResultsProbe::find_continue` — crops `continue_region` and maps matches back to frame px.
- `StoreLogSink` — not-a-log, duplicate, save failure, success (fake `LogStore`).
- `EngineCtx::poll` with fake `WindowProvider`/`FrameCapturer`/`ResultsProbe`/`OverlayPresenter`:
  results appear → drawer shown and rendered before any Continue OCR; next poll → shield;
  drawer open → shield stays; save → shield down; results gone → shield hidden; window lost or
  game unfocused → all hidden; no redundant presenter calls.
- UI: drawer reducer (auto-open once per results entry, close/saved) and outcome classification
  (vitest).
- Manual (release build): detection delay after the Battle Log label appears; drawer handle and
  slide; focus gating when switching apps and when clicking into the drawer; Dock reopen;
  windowed + fullscreen, multi-monitor, window moved mid-match, ⌘V into the paste box.

## Out of Scope (v1)

- Uploading to the Workshop (needs desktop auth, a deck picker, and an API).
- Windows support.
- Wire capture (research only; see `docs/research/ptcgl-battle-data-capture.md`).
