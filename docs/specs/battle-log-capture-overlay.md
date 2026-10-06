# Battle-log Capture Overlay (Capture Tab + Continue Shield)

> **Status:** Approved design — not yet planned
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
- **Forcing function.** On the results screen, a **Continue shield** covers Continue until the
  log is saved or the player dismisses it.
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
Stopped ──start──▶ NoWindow ◀──window lost── (any running state)
NoWindow ──window found──▶ InMatch
InMatch ──results detected──▶ Results { shield: Up }
Results{Up} ──log saved──▶ Results { shield: Saved }
Results{Up} ──shield X / tab X──▶ Results { shield: Dismissed }
Results{*} ──results gone (REARM_CLEAR_POLLS)──▶ InMatch
```

```rust
pub enum ShieldStatus { Up, Saved, Dismissed }

pub enum OverlayState {
    Stopped,
    NoWindow,
    InMatch,
    Results { shield: ShieldStatus, continue_rect: Option<ScreenRect> },
}

pub enum OverlayEvent {
    Started,
    Stopped,
    WindowFound(WindowInfo),
    WindowLost,
    ResultsDetected { continue_rect: Option<ScreenRect> },
    ResultsGone,
    LogSaved,
    Dismissed,
}

/// Pure transition; no I/O. Unit-tested exhaustively.
pub fn transition(state: &OverlayState, event: &OverlayEvent) -> OverlayState;
```

### Detection (engine loop, read-only)

- Poll every `POLL_FAST_MS` (120ms) while a game window exists; `POLL_MS` (600ms) otherwise.
- **Results present** = the results-screen Battle Log tab is found in `battle_log_region`
  (existing region OCR + periodic full-frame sweep filtered by `is_results_screen_tab`),
  **or** the drawer title is found in `drawer_title_region`. The drawer check matters: opening
  the Battle Log drawer to Export can hide the results-screen tab, and that must not read as
  "results gone" mid-export.
- **Results gone** = neither signal for `REARM_CLEAR_POLLS` (3) consecutive polls.
- **Continue location**: on `ResultsDetected`, one full-frame OCR for `continue_needles()`;
  the text box is converted frame-px → screen points (`frame_to_point_scale`, window origin)
  and padded by `SHIELD_PAD_X_PT` / `SHIELD_PAD_Y_PT`. If Continue is not found, retry on each
  poll; until located the shield is not shown (tab still moves to bottom-center).

### Capture tab

- A frameless, transparent, always-on-top, non-resizable Tauri webview window (label
  `capture-tab`), sized in points, positioned relative to the game window:
  - **InMatch:** peeks from the game window's **bottom-right corner** (inset
    `TAB_CORNER_INSET_PT`).
  - **Results:** **bottom-center**, below `battle_log_region` (y > 0.86 of the window) so it
    never covers the results-screen Battle Log tab the player must click.
  - **Results{Saved}:** tucked deeper (only a sliver visible) at the same anchor.
- Collapsed: a small labelled tab. Click → expands to a `Textarea` + Submit + X.
- Submit → `Button isLoading` spinner → `submit_battle_log` command:
  - text fails `looks_like_battle_log` → inline field error, stays expanded.
  - already-saved text (`SeenHashes`) → treated as success.
  - saved → collapse, emit `LogSaved`, tab tucks deeper.
  - store failure → inline `Callout` error with the message, stays expanded.
- X or Esc collapses; on the results screen it also emits `Dismissed` (escape hatch).

### Continue shield

- A separate small window (label `continue-shield`) placed exactly over `continue_rect`.
  Slightly opaque (macOS passes clicks through fully transparent pixels) with the text
  "Export your battle log first" and its own X (→ `Dismissed`).
- Visible only in `Results { shield: Up, continue_rect: Some(_) }`.

### Window anchoring

- `WindowTracker` re-reads the game window bounds every poll; overlay windows are repositioned
  only when bounds change. Hidden when the game window is not found or minimized.
- Both overlay windows: `decorations(false)`, `transparent(true)`, `always_on_top(true)`,
  `skip_taskbar(true)`, `shadow(false)`, `resizable(false)`, `focused(false)`,
  `visible_on_all_workspaces(true)`; requires `app.macOSPrivateApi: true` in
  `tauri.conf.json`. For a fullscreen game, the NSWindow collection behaviour adds
  `fullScreenAuxiliary` and the level is raised above the game (via `objc2`).

## Interfaces

Errors derive `thiserror::Error` (new dependency; the crate uses `String` errors today).

Starting constants (points), verified against a live screenshot in the first plan task:
`SHIELD_PAD_X_PT = 16`, `SHIELD_PAD_Y_PT = 10`, `TAB_CORNER_INSET_PT = 12`,
collapsed tab `120×28`, expanded tab `360×220`, tucked sliver `120×8`.

```rust
/// A rectangle in global screen points.
pub struct ScreenRect { pub x: f64, pub y: f64, pub width: f64, pub height: f64 }

pub enum TabAnchor { Corner, Center, CenterTucked }

#[derive(Debug, thiserror::Error)]
pub enum OverlayError {
    #[error("overlay window `{label}` unavailable: {reason}")]
    WindowUnavailable { label: &'static str, reason: String },
    #[error("failed to position overlay `{label}`: {reason}")]
    Position { label: &'static str, reason: String },
}

/// Side-effect port for the two overlay windows; Tauri-backed in prod, fake in tests.
pub trait OverlayPresenter {
    fn show_tab(&self, game: &WindowInfo, anchor: TabAnchor) -> Result<(), OverlayError>;
    fn hide_tab(&self) -> Result<(), OverlayError>;
    fn show_shield(&self, rect: ScreenRect) -> Result<(), OverlayError>;
    fn hide_shield(&self) -> Result<(), OverlayError>;
}

/// Pure: where the tab goes for a given game window + anchor.
pub fn tab_rect(game: &WindowInfo, anchor: TabAnchor) -> ScreenRect;

/// Pure: padded shield rect from a frame-space OCR match.
pub fn shield_rect(game: &WindowInfo, frame: &Frame, m: &TextMatch) -> ScreenRect;

#[derive(Debug, thiserror::Error, serde::Serialize)]
pub enum SubmitError {
    #[error("that doesn't look like a PTCG Live battle log")]
    NotABattleLog,
    #[error("couldn't save the log: {0}")]
    Store(String),
}

pub enum SubmitOutcome { Saved { path: String }, AlreadySaved }

/// Port so v2 can add upload behind the same command.
pub trait LogSink {
    fn submit(&self, text: &str) -> Result<SubmitOutcome, SubmitError>;
}

/// Tauri command invoked by the capture tab.
#[tauri::command]
fn submit_battle_log(text: String) -> Result<SubmitOutcome, SubmitError>;

/// Tauri command for the tab/shield X.
#[tauri::command]
fn dismiss_shield();
```

UI (`apps/battle-log-capture/ui`): a `CaptureTab` route rendered in the `capture-tab` window
and a `ContinueShield` route in the `continue-shield` window, both composed from `@pokedojo/ui`
primitives (`Button isLoading`, `Textarea`, `Callout`) per `docs/agents/ui-guidelines.md`.
The engine emits `overlay://state` events; both windows render from that state.

## Error Handling

- Overlay window failures (`OverlayError`) are logged and surfaced in the main window's
  `StatusPanel`; detection keeps running.
- Screen Recording not granted → main window shows the existing permission prompt; overlays
  stay hidden (no detection, so no shield).
- OCR miss → no shield; the corner tab is still always available, so a log can be pasted.

## Testing

- `overlay_state::transition` — every (state, event) pair, incl. drawer-open not ending results.
- `tab_rect` / `shield_rect` — Retina (2x) and 1x, window origin offsets, center tab below
  `battle_log_region`.
- `LogSink` — not-a-log, duplicate, save failure, success (temp dir).
- Engine loop with fake `WindowProvider`/`FrameCapturer`/`TextRecognizer`/`OverlayPresenter`:
  results appear → shield up; drawer open → shield stays; save → shield down; results gone →
  tab back to corner.
- Manual: windowed + fullscreen game, multi-monitor, window moved mid-match.

## Out of Scope (v1)

- Uploading to the Workshop (needs desktop auth, a deck picker, and an API).
- Windows support.
- Wire capture (research only; see `docs/research/ptcgl-battle-data-capture.md`).
