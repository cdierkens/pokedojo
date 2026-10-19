# Battle-log Capture Overlay (Capture Drawer + Continue Shield)

> **Moved (2026-10-12):** the capture app now lives in [cdierkens/ptcgl-battle-log-tracker](https://github.com/cdierkens/ptcgl-battle-log-tracker). This document is history; that repo's specs and ADRs are current.

> **Status:** Revision 3 (UX pass, 2026-10-07): the drawer becomes a tabbed in-game hub with a
> results-only match card; Start/Stop → a "Prompt to save after each match" setting;
> opt-in clipboard auto-save with Undo; parsed match rows; handle states; Windows anchoring design.
> Revision 3 sections supersede anything they contradict below.
> Revision 2 (live-test feedback, 2026-10-06): tab → bottom-left capture drawer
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

- **Player-driven.** The player clicks Export in-game and pastes into the **capture drawer**
  (or, if they opt in, the app saves the exported log from the clipboard — Revision 3).
  The app never sends input to the game.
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
- The passive `capture_clipboard` poll and `platform/clipboard.rs` (`arboard`). (Revision 3
  re-adds an opt-in, results-only clipboard watch — see ADR 0013's amendment.)
- Discover mode (`mode.rs`, `run_discover`, `calibration.rs`, `template.rs`, Export-icon
  regions in `buttons.rs`) and its UI.
- Capture states for the click sequence (`LogTabDetected` … `CloseDetected`,
  `ExportPressed`, `ConfirmPressed`, `AwaitingNextMatch`) in `state.rs`.

Kept: `XcapWindowProvider`, the frame capturer, OCR (`platform/ocr.rs`), `coords.rs`,
`battle_log_needles`/`continue_needles`/`battle_log_region`/`drawer_title_region`,
`gate::looks_like_battle_log`, `SeenHashes` dedupe, `FsLogStore`, the logs browser.

## Revision 3 — UX

Principles: invisible during play, unmissable at results, quiet after save. The game stays the
active app; nothing takes focus unless the player clicks into the drawer. No raw engine text in
the player's path.

### Copy rules

Sentence case everywhere. In-game labels are proper nouns and keep the game's casing so
instructions mirror the screen: **Battle Log**, **Export**, **Continue**. Examples: "Save Battle
Log", "Battle Log saved", "Continue without saving", "In the game: Battle Log → Export".

### Handle

Same 140×32pt rect as revision 2. The handle is the always-available entry to the hub (past
matches, settings): it shows in **every** state while the game window is found and is the active
app — mid-match, on results, after saving. It hides only when another app is active or no game
window exists (nothing to anchor to); the Dock icon opens the same hub then. Not to be
confused with the match card, which is a section *inside* the drawer.

| Overlay state | Label | Look |
|---|---|---|
| InMatch | Battle Log | quiet (`variant="outline"`), low emphasis |
| Results { Up } | Save Battle Log | `brand`, one pulse on entry (none under `prefers-reduced-motion`) |
| Results { Saved } | ✓ Saved | `positive` (icon + text, not colour only) |
| Results { Dismissed } | Save Battle Log | `brand`, no pulse |

Clicking the handle opens the drawer and focuses the paste box (the click already activated our
window, so this steals nothing). Auto-open (below) never focuses.

### Prompts setting (replaces Start/Stop)

- Start/Stop capture, `get/set_capture_running`, the `capture://running` event, and the
  `Stopped`/`Started` state/event are removed. Detection runs whenever the app runs; quitting is
  the off switch.
- New persisted setting **`prompt_after_match: bool`** (default `true`), shown as "Prompt to save
  after each match" in Settings. When `false`: no auto-open and no Continue shield;
  detection and the handle's results states still work.
- Auto-open (revision 2 rules) and the shield are both gated on it.

### Clipboard auto-save (opt-in)

- New persisted setting **`clipboard_autosave: bool`** (default `false`), "Save Battle Logs from
  the clipboard automatically", in Settings. Turning it on shows a one-line privacy
  note: the app looks at the clipboard only on the results screen, only when it changes, and never
  stores anything that isn't a battle log.
- On entering `Results`, the engine records the clipboard change count as a baseline. While
  `Results { Up | Dismissed }`, the setting is on, and overlays are visible (game focused), each
  poll compares the change count (cheap, no content read). On a change it reads text once:
  - skipped if the pasteboard carries `org.nspasteboard.ConcealedType` or
    `org.nspasteboard.TransientType` (password managers);
  - otherwise submitted through the same `LogSink`; a non-log or duplicate is ignored silently.
  - Saved → `LogSaved` (shield drops), the match card shows "Saved · vs <opponent>" with
    **Undo** for 8s, and the drawer closes after that if the player hasn't interacted with it.
- Because only changes *after* the results screen appeared are considered, a stale log already on
  the clipboard is never auto-saved (narrows the revision 2 stale-paste limitation for this path).
- **Undo** moves the saved file to the Trash, forgets its hash, and sends `SaveUndone` →
  `Results { Up }` (shield returns if still applicable).
- Clipboard text is never logged. If a read fails or the OS blocks it, the engine disables
  auto-save for the session, surfaces a Help-tab note, and manual paste keeps working.
- **macOS pasteboard privacy (15.4+):** programmatic reads of the general pasteboard raise a
  system "allow paste" alert by default; after the first alert the user picks Ask / Always Allow /
  Always Deny in System Settings (`NSPasteboard.accessBehavior`). Reading `changeCount` is
  metadata and is expected not to prompt (verified in the macOS clipboard task). So: turning the setting on performs one read immediately (the
  alert appears then, in context, with our privacy note beside it — never mid-match); while
  enabled, `accessBehavior == .alwaysDeny` turns auto-save off with "Clipboard access is denied
  in System Settings → Privacy & Security"; `.ask` keeps working but
  warns that macOS will prompt on each save and suggests Always Allow. Manual ⌘V is user-
  initiated and never prompts.

### Hub layout (drawer and main window)

The drawer and the main window render the same hub (`Hub`), replacing today's single scroll.

- **Header:** "Battle Log Capture" · status chip · close (drawer only; × and Esc).
  Status chip: Waiting for the game / Watching / Ready to save / Saved / Permission needed.
- **Match card** — a section inside the drawer, pinned above the tabs only in `Results`:
  - `Up`/`Dismissed`: "In the game: Battle Log → Export", then either "…we'll save it
    automatically" (clipboard on) or the paste box + **Save** (⌘↵).
  - `Saved`: "Saved · vs <opponent> · <W/L>" (+ **Undo** when it came from the clipboard).
  - Paste-box outcomes unchanged from revision 2 (inline field errors).
- **Tabs** (`Tabs` primitive), default **Matches**:
  - **Matches:** match rows (below); empty state explains the loop using the game's labels.
  - **Settings:** player name, save folder (native folder picker + "Show in Finder", not a
    free-text path), Prompt to save after each match, Save Battle Logs from the clipboard
    automatically. An Account section is added when upload ships.
  - **Help:** Screen Recording status + "Open System Settings", detection health ("Last results
    screen 3m ago"), the event history (today's `StatusPanel` list), "Copy diagnostic report"
    (state + recent events; never log or clipboard text). Overlay errors appear here, plus a
    "Something needs attention" dot on the Help tab.
- Outside `Results`, auto-open never happens, so the drawer is only ever opened by the player.

### Match rows

- `list_logs` is unchanged. The UI reads each log once (cached by file name) and derives the row
  with `analyzeBattleLog(raw, { playerName })` from `@pokedojo/logic`:
  **W / L / —** · "vs <opponentName>" · prizes "6–3" · relative time ("12m ago").
  Unparseable or missing player name → "<date> · Battle Log" with a Settings hint for the name.
- Row click → detail: the summary (result, prizes, KOs, turns) and a "View raw log" disclosure.
- Row actions (overflow `Menu` primitive): **Copy Battle Log** (full text), **Show in Finder**,
  **Delete…** (`ConfirmDialog`; moves the file to the Trash and forgets its hash).
- "Copy name" is removed. Archetypes and per-log upload status are added when upload ships
  (rows reserve a trailing slot for a status chip).

### No tray

There is no menu-bar icon. The drawer handle is the single entry point while the game is open;
the Dock icon opens the same hub otherwise. A tray duplicated the handle, and on notched Macs with
a full menu bar macOS hides it behind the notch (seen in testing), so it can't be relied on.

### First run

When there's no settings file, the main window opens to a three-step setup instead of the hub:
1. Screen Recording — why it's needed, **Open System Settings**, live detection of the grant,
   and an explicit "Quit & reopen" button when macOS requires a relaunch. "Not now" is allowed.
2. Player name — needed for W/L ("as shown in PTCG Live").
3. Clipboard auto-save — off by default, with the privacy note.
Then "You're set. Start a match — we'll show up on the results screen." The window can be closed.

### Accessibility

Keyboard: Tab order through header → match card → tabs → content; Esc closes the drawer;
⌘↵ saves; the shield's button is keyboard-operable. Visible focus rings. Handle states have
screen-reader labels. Saved state is never colour-only. `prefers-reduced-motion` disables the
pulse and the slide.

### Window anchoring — invariants (all platforms)

- Overlays track the game window's move, resize, monitor, and scale changes; hide while it's
  minimized, unfocused, or not found; and reappear when it settles. While the window is being
  dragged or resized (bounds changed on consecutive polls), overlays hide instead of chasing,
  and come back on the first stable poll.
- Overlays never take focus except when the player clicks into the drawer.
- Supported game modes: windowed and borderless fullscreen. If an exclusive-fullscreen mode
  exists and overlays can't draw over it, the hub's status chip reads "Switch PTCG Live to windowed or
  borderless to see prompts" (clipboard auto-save still works — it needs no overlay). Verify
  which modes PTCGL offers on each OS during planning.

### Windows anchoring (design; implemented in a later revision)

Behind the existing ports, so the engine and UI don't change:
- `WindowProvider`: find the PTCGL top-level window (process + class), bounds via
  `DwmGetWindowAttribute(DWMWA_EXTENDED_FRAME_BOUNDS)`; the process is per-monitor-v2 DPI aware.
- `FocusProbe`: `GetForegroundWindow` → `GetWindowThreadProcessId`.
- Change detection: `SetWinEventHook` for `EVENT_SYSTEM_FOREGROUND`,
  `EVENT_OBJECT_LOCATIONCHANGE` (filtered to the game hwnd), `EVENT_SYSTEM_MINIMIZESTART/END`,
  `EVENT_SYSTEM_MOVESIZESTART/END`, `EVENT_OBJECT_DESTROY`, plus a 1s reconcile poll for missed
  events. Detection OCR keeps its existing cadence.
- `OverlayPresenter`: overlay windows with `WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE`
  shown with `SW_SHOWNOACTIVATE`; the drawer drops `WS_EX_NOACTIVATE` only while open so Ctrl+V
  reaches the paste box. Windows sized to content (no transparent click-blocking area), as on
  macOS.
- `ClipboardProbe`: `GetClipboardSequenceNumber` for the change count;
  skip formats `ExcludeClipboardContentFromMonitorProcessing` / `CanIncludeInClipboardHistory = 0`.
- OCR: `Windows.Media.Ocr` behind the existing `TextRecognizer`.

## Behaviour

### Overlay state machine (pure, in `overlay_state.rs`)

```
(initial) NoWindow
(any) ──PermissionDenied──▶ PermissionRequired
PermissionRequired | NoWindow ──WindowFound──▶ InMatch
PermissionRequired | InMatch | Results ──WindowLost──▶ NoWindow
InMatch ──ResultsDetected──▶ Results { Up, continue_rect: None }
Results { s, _ } ──ContinueLocated(r)──▶ Results { s, Some(r) }
Results { Up | Dismissed } ──LogSaved──▶ Results { Saved }
Results { Saved, r } ──SaveUndone──▶ Results { Up, r }
Results { Up } ──Dismissed──▶ Results { Dismissed }
Results ──ResultsGone──▶ InMatch
```

Every other (state, event) pair is a no-op. Display names (status events and
`get_capture_state`): `PermissionRequired`, `NoWindow`, `InMatch`, `Results`, `Saved`,
`Dismissed`. (Revision 3 removed `Stopped`/`Started`.)

| State | Drawer handle | Continue shield |
|---|---|---|
| PermissionRequired / NoWindow | hidden | hidden |
| InMatch | "Battle Log" (quiet) | hidden |
| Results { Up } | "Save Battle Log"; drawer auto-opens once on entry † | shown once `continue_rect` is located † |
| Results { Dismissed } | "Save Battle Log" | hidden |
| Results { Saved } | "✓ Saved" | hidden |

Every "shown" above additionally requires **game focus** (see Visibility).
† Only when the `prompt_after_match` setting is on (Revision 3).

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
- Contents: the hub (Revision 3 — header, results-only match card, Matches · Settings · Help
  tabs), the same component the main window renders. Close (×) in the header; Esc closes it.
- **Auto-open** (only when `prompt_after_match` is on): on entering `Results`, the drawer opens
  to the match card once, without taking focus (the player clicks the box, then ⌘V). If they
  close it while the shield is up it stays closed until the next results screen. It closes after
  a save, and on leaving the results screen (e.g. after Continue without saving → Continue) so it
  never covers the next match.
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
  transparent pixels, so it must be opaque). Text "Save your Battle Log first" plus a
  **Continue without saving** button → `dismiss_shield` → `Dismissed` (the escape hatch; no
  extra confirmation). Shown only when `prompt_after_match` is on.
- Minimum size 240×44pt, centered on the located Continue label; padding 16×10pt.

### Main window

- Renders the same hub as the drawer (no close button). Hidden at launch (`visible: false`),
  except on first run (no settings file → the setup flow) or when Screen Recording is not yet
  granted. The Dock icon (`RunEvent::Reopen`) shows it.
  Closing it **hides** it; the app quits from ⌘Q or the Dock.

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
    PermissionRequired, NoWindow, InMatch,
    Results { shield: ShieldStatus, continue_rect: Option<ScreenRect> },
}
pub enum OverlayEvent {
    PermissionDenied, WindowFound, WindowLost, ResultsDetected, ContinueLocated(ScreenRect),
    ResultsGone, LogSaved, SaveUndone, Dismissed,
}
pub fn transition(state: OverlayState, event: OverlayEvent) -> OverlayState;
impl OverlayState {
    pub fn drawer_visible(&self) -> bool;
    /// `None` when `prompts` (the `prompt_after_match` setting) is off.
    pub fn shield_rect(&self, prompts: bool) -> Option<ScreenRect>;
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

// clipboard.rs (Revision 3)
pub trait ClipboardProbe: Send {
    /// Cheap change counter (NSPasteboard.changeCount / GetClipboardSequenceNumber).
    fn change_count(&self) -> u64;
    /// `Ok(None)` when the content is concealed/transient or not text.
    fn read_text(&self) -> Result<Option<String>, ClipboardError>;
}
#[derive(Debug, thiserror::Error)]
pub enum ClipboardError { #[error("clipboard unavailable: {0}")] Unavailable(String) }
/// Pure: armed with a baseline on entering Results; yields `true` once per change after it.
pub struct ClipboardWatch { /* baseline: Option<u64> */ }
impl ClipboardWatch {
    pub fn arm(&mut self, count: u64);
    pub fn disarm(&mut self);
    pub fn changed(&mut self, count: u64) -> bool;
}

// settings.rs (Revision 3 additions; serde defaults keep old files loading)
pub struct Settings {
    pub player_name: String,
    pub output_dir: String,
    #[serde(default = "yes")] pub prompt_after_match: bool,
    #[serde(default)] pub clipboard_autosave: bool,
}

// logs.rs (Revision 3)
#[derive(Debug, thiserror::Error)]
pub enum LogFileError { NotFound(String), Io(String) }
pub fn trash_log(dir: &Path, file_name: &str) -> Result<(), LogFileError>; // `trash` crate
pub fn reveal_log(dir: &Path, file_name: &str) -> Result<(), LogFileError>;

// commands.rs
#[tauri::command] fn submit_battle_log(text: String) -> Result<SubmitOutcome, SubmitError>;
#[tauri::command] fn dismiss_shield();
#[tauri::command] fn set_drawer_open(open: bool) -> Result<(), String>;
// Revision 3
#[tauri::command] fn undo_last_save() -> Result<(), String>;      // trash + forget hash + SaveUndone
#[tauri::command] fn delete_log(file_name: String) -> Result<(), String>; // trash + forget hash
#[tauri::command] fn reveal_log(file_name: String) -> Result<(), String>;
#[tauri::command] fn pick_output_dir() -> Result<Option<String>, String>; // native folder dialog
#[tauri::command] fn copy_diagnostics() -> Result<String, String>;
// removed: get_capture_running, set_capture_running
```

Revision 3 events: `settings://changed` (`Settings`, every window), `overlay://state`
gains `{ autosaved: bool, path: Option<String> }` on `Saved`.

Revision 3 UI: `Hub` (header + `MatchCard` + `Tabs`) replaces `App`; `StatusPanel` moves into
the Help tab; `LogsBrowser` becomes `MatchList` (rows derived in `lib/match-row.ts`, a pure
function over `analyzeBattleLog` output, vitest); first run is `SetupFlow`. New primitives
added to `packages/ui` first: **`Tabs`** and **`Menu`** (overflow menu). `CopyButton`,
`ConfirmDialog`, `Switch`, `EmptyState`, `Skeleton`, `Callout` are reused. The UI app gains a
`@pokedojo/logic` dependency.

Engine → UI events: `capture-status` (existing, main window) and `overlay://state`
(`{ state: <display name> }`, overlay windows). UI → engine: `LogSaved` / `SaveUndone` / `Dismissed` over an
`mpsc` channel drained at the top of each poll.

UI (`apps/battle-log-capture/ui`): `main.tsx` renders by window label — `main` → `App`,
`capture-drawer` → `CaptureDrawer` (handle + sliding panel around `App`), `continue-shield` →
`ContinueShield` (overlay windows get a transparent body). `App` gains the `PasteBox` on top.
The paste/drawer interaction state is a pure reducer (`lib/capture-drawer.ts`, vitest);
components compose `@pokedojo/ui` primitives (`Button isLoading`, `Field`, `Textarea`, `Callout`)
per `docs/agents/ui-guidelines.md`.

## Error Handling

- Overlay window failures (`OverlayError`) are logged once per distinct error and surfaced in
  the Help tab's event history as "Overlay window error — <reason>" (then "Overlay windows
  recovered"), with an attention dot on the Help tab; detection keeps running.
- Match rows and the match card refresh when the overlay state becomes `Saved`.
- Closing the main window hides it; ⌘Q / Dock quits.
- Screen Recording not granted → the main window is shown at launch on the permission step;
  overlays stay hidden (no detection, so no shield). The status chip reads
  "Permission needed".
- OCR miss → no shield and no auto-open; the bottom-left handle is still available, so a log can
  be pasted.
- Clipboard read error → auto-save off for the session, Help-tab note, manual paste unaffected.
- Delete / Undo / Reveal failures → inline `Callout` in the row or match card.
- Unparseable log → row falls back to "<date> · Battle Log"; never an error state.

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
- Revision 3:
  - `transition` — `SaveUndone`, no `Stopped`; `shield_rect(prompts=false)` is `None`.
  - `ClipboardWatch` — no change before arm, one `true` per change after arm, disarm on leave.
  - `EngineCtx::poll` with a fake `ClipboardProbe`: change during Results + focused + enabled →
    submit; a log already on the clipboard before Results → ignored; concealed → ignored;
    setting off → never reads; prompts off → no auto-open/shield but handle state still changes;
    bounds changing on consecutive polls → overlays hidden until stable.
  - Settings — old files without the new fields load with defaults.
  - `lib/match-row.ts` — W/L/—, opponent, prizes, unparseable fallback, missing player name.
  - `Tabs`/`Menu` primitives — keyboard navigation and ARIA roles (vitest + stories).
- Manual (release build): detection delay after the Battle Log label appears; drawer handle and
  slide; focus gating when switching apps and when clicking into the drawer; Dock reopen;
  windowed + fullscreen, multi-monitor, window moved mid-match, ⌘V into the paste box.
  Revision 3: Export → auto-save → Undo; Settings toggles sync across the drawer and main window; first-run flow from a
  fresh settings file; reduced motion; VoiceOver labels on the handle and shield.

## Out of Scope (v1)

- Uploading to pokedojo.pro / Training Court (needs account linking via browser OAuth, an API,
  and per-log sync status; the Settings tab and match rows reserve space for it). When it ships:
  manual per-log upload first, auto-upload as an Account setting after.
- Windows implementation (Revision 3 records the anchoring design only).
- Archetype detection on the desktop (arrives with upload, where profiles are current).
- Launch at login.
- Wire capture (research only; see `docs/research/ptcgl-battle-data-capture.md`).
