# Battle-log capture — discover-mode calibration + template-matched Export anchor

> **Moved (2026-10-12):** the capture app now lives in [cdierkens/ptcgl-battle-log-capture](https://github.com/cdierkens/ptcgl-battle-log-capture). This document is history; that repo's specs and ADRs are current.

**Status:** Draft
**Date:** 2026-09-29
**Supersedes/extends:** `apps/battle-log-capture` (the Tauri capture engine, `b45fade9`/`6022643e`)

## Problem

The capture engine locates the icon-only **Export** control in the Battle Log
drawer by a hard-coded fractional position (`buttons::export_icon()` =
`0.9621/0.0662`). That position was measured once from one client; it is the
weakest link in the sequence and the slowest path to capture is the
`PanelOpened` step (OCR drawer title + up to 5×450ms re-clicks + fixed-fraction
click). The net effect the user reports: **clicking "Continue" too early out of
habit races the auto-export and the log is never copied**, so the passive
clipboard safety-net has nothing to save.

Two fixes, both covered here. The first is the calibration + template anchor
(the bulk of this spec). The second — re-arming on the localized "Continue"
button instead of "Battle Log tab disappeared" — is Slice A below.

## Decisions

1. **Calibration, not shipped assets.** No static PNG of the Export icon is
   committed. Instead a **discover mode** captures reference templates from the
   live client at setup time ("see what's on screen at the time"). The user runs
   the app in discover mode, opens a match's results screen and the Battle Log
   drawer once; the engine snapshots the Export-icon region and saves it.
2. **Discover mode is a persisted toggle, no wizard UI.** A `Mode` (`capture` |
   `discover`) is persisted independently of the user-editable settings, so the
   existing settings form cannot clobber it. Toggled via a `mode.json` file or
   the new `get_mode`/`set_mode` Tauri commands. No React UI in this slice.
3. **Location is a seed, the template is the anchor.** At capture time the Export
   icon's known header position (`export_icon()`) seeds a crop region. At run time
   the engine template-matches the saved image; the fixed fraction remains only a
   fallback for the uncalibrated/stale case. The drawer top-right remains a search
   *window* (perf + false-positive guard), not the anchor.
4. **Scale-aware matching.** Templates record the pixel density at capture time
   (frame px per window pt, `frame_to_point_scale`). At match time the template is
   resized to the current frame's density before normalized cross-correlation, so
   Retina (2x) and non-Retina (1x) captures both match.

## Changes

All in `apps/battle-log-capture/src-tauri/src/`. No TypeScript, no `apps/web`.

### `src/mode.rs` (new)

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode { Capture, Discover }

impl Default for Mode { /* Capture */ }

pub fn mode_path() -> PathBuf;                 // base_dir()/mode.json
pub fn load() -> Mode;                         // missing/corrupt -> Capture
pub fn save(mode: Mode) -> Result<(), String>;
```

### `src/calibration.rs` (new)

```rust
/// A captured reference template plus the pixel density it was captured at.
pub struct Calibration {
    pub template: RgbaImage,   // RGBA of the cropped region
    pub scale: f32,            // frame px / window pt at capture time
}

pub const EXPORT_ICON_FILE: &str = "export_icon.png";

pub fn calibration_dir() -> PathBuf;           // base_dir()/calibration
pub fn export_icon_region() -> RelativeRect;   // seed box around export_icon()

pub fn save_export_icon(frame: &Frame, scale: f32) -> Result<PathBuf, String>;
pub fn load_export_icon() -> Option<Calibration>;   // None if missing/corrupt

// pure, testable
pub fn crop_to_rgba(frame: &Frame, rect: RelativeRect) -> Option<RgbaImage>;
```

Scale is persisted in a sidecar `export_icon.scale` text file next to the PNG
(simplest round-trip; a JSON manifest arrives with the Close-icon slice).

### `src/buttons.rs`

- Add `pub fn export_icon_region() -> RelativeRect` bounding `export_icon()`
  (a ~0.09×0.08 window-fraction box around the measured header position). The
  existing `export_icon()` and `close_icon()` fractions are unchanged.

### `src/ports.rs`

```rust
/// Finds a calibrated template in a frame; returns the center in frame pixels.
pub trait TemplateMatcher {
    fn find(&self, frame: &Frame, template: &RgbaImage, template_scale: f32, frame_scale: f32) -> Option<Point>;
}
```

### `src/platform/template.rs` (new)

`pub struct ImageprocTemplateMatcher;` — impl via `imageproc`:
resize template by `frame_scale / template_scale`, `match_template`
(`NormalizedCrossCorrelation`), `find_extremes`, return `max_value_location`
center only when the score exceeds `SCORE_THRESHOLD` (0.8). Non-macOS parity is
irrelevant here — the matcher is pure Rust and works everywhere.

### `src/commands.rs`

Add `get_mode() -> Mode` and `set_mode(mode: Mode) -> Result<(), String>`.

### `src/engine.rs`

- `run` loads `mode::load()` once; when `Discover`, it runs a **discover loop**
  instead of the capture loop: find window → capture frame → if the drawer is
  open (existing `drawer_title_region()` OCR) and no template is saved yet,
  `save_export_icon(frame, frame_scale)` and log the discovery. No clicks, no
  clipboard, no log saving.
- `PanelOpened` (capture mode): if `load_export_icon()` yields a template, match
  it (search confined to the drawer header); on a hit, click the matched center
  (frame→point via the existing `click_point` math) in one step, skipping the
  OCR-title confirmation. On a miss or when uncalibrated, fall back to the
  existing OCR-title + fixed-fraction path unchanged.
- **Slice A — auto-click Continue:** after a capture, `AwaitingNextMatch` now
  clicks the localized "Continue" button itself (re-clicked on a 1s gap if a
  click misses) so the player never has to — and can't click it too early out
  of habit before the export lands — then re-arms once the button is gone.
  Adds `continue_label` to `ButtonLabels` (values sourced from PTCG Live's
  `localization-cache`, key `global_continue`) and `continue_needles()`.

## Test cases

- `mode::load` returns `Capture` when `mode.json` is missing or corrupt; round-trips
  `Discover`.
- `crop_to_rgba` extracts the correct sub-image for a synthetic frame; returns
  `None` on a degenerate/out-of-bounds rect.
- `save_export_icon` + `load_export_icon` round-trip (temp dir): dimensions and
  scale survive; `load_export_icon` is `None` before any save.
- `ImageprocTemplateMatcher::find` locates a synthetic block in a larger synthetic
  frame at 1x; the same block resized to 2x matches when `template_scale ==
  frame_scale` (no resize) and when scales differ (resize path); a below-threshold
  frame returns `None`; an empty/degenerate template returns `None`.
- `PanelOpened` action is the template-matched click point when the match exceeds
  threshold, and the fixed-fraction fallback when the match misses or no template
  is loaded (fake `TemplateMatcher`, fake `WindowInfo`).
- `continue_needles()` covers all 7 locales and includes English "Continue" and
  German "Fortfahren" (sourced from the `localization-cache`, key
  `global_continue`).

## Out of scope

- Close-icon template match (keeps its fraction for now).
- Calibration of the "Battle Log" tab (still OCR, location-seeded).
- Multi-resolution re-calibration UI and React `SettingsForm`/status-label
  changes (Rust engine only).
- Ingestion/parsing of captured logs (unchanged from the base spec).
