# Battle-log Capture Overlay — Implementation Plan

> **Moved (2026-10-12):** the capture app now lives in [cdierkens/ptcgl-battle-log-tracker](https://github.com/cdierkens/ptcgl-battle-log-tracker). This document is history; that repo's specs and ADRs are current.

> **Spec:** `docs/specs/battle-log-capture-overlay.md` · **ADR:** `docs/adr/0013-battle-log-capture-overlay-no-automation.md`
> **Branch:** `feat/capture-overlay` (worktree `.worktrees/feat/capture-overlay`)

Paths below are relative to `apps/battle-log-capture/` unless they start with `docs/`.
`RS` = `apps/battle-log-capture/src-tauri`, `UI` = `apps/battle-log-capture/ui`.

**Commands**
- Rust tests: `cd apps/battle-log-capture/src-tauri && cargo test --quiet`
  (needs `ui/dist`; if missing run `cd apps/battle-log-capture/ui && pnpm build` once)
- UI: `cd apps/battle-log-capture/ui && pnpm test && pnpm typecheck && pnpm lint`

Every commit ends with the trailer `Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`.
The pre-commit hook runs `pnpm lint -- --fix && pnpm typecheck` (repo-wide).

Baseline (fresh worktree): Rust 90 passing; UI 4 passing; typecheck + lint clean.

| # | Task | Status |
|---|---|---|
| 1 | Adding overlay geometry | ✅ |
| 2 | Adding the overlay state machine | ✅ |
| 3 | Adding results tracking | ✅ |
| 4 | Adding the OCR results probe | ✅ |
| 5 | Adding the log sink | ✅ |
| 6 | Adding the OverlayPresenter port | ✅ |
| 7 | Implementing the Tauri overlay presenter | ✅ |
| 8 | Rewriting the engine as detect-only and wiring commands | ✅ |
| 9 | Removing the auto-pilot | ✅ |
| 10 | Adding overlay bindings and state labels to the UI | ✅ |
| 11 | Adding the capture-tab reducer | ✅ |
| 12 | Building the capture tab | ✅ |
| 13 | Building the Continue shield and routing windows | ✅ |
| 14 | Updating the research doc | ✅ |
| 15 | Verifying manually against the live game | ⬜ |

---

## Task 1: Adding overlay geometry

**Files:** `RS/src/overlay_geometry.rs` (new), `RS/src/lib.rs`

### Edit 1.1: register the module
**File:** `RS/src/lib.rs`
old_str:
```
pub mod mode;
pub mod platform;
```
new_str:
```
pub mod mode;
pub mod overlay_geometry;
pub mod platform;
```

### Edit 1.2: new file `RS/src/overlay_geometry.rs`
```rust
//! Pure overlay geometry: where the capture tab and Continue shield sit for a
//! given game window. All values are in points (window geometry units), never
//! captured-frame pixels.

use crate::coords::frame_to_point_scale;
use crate::ports::{Frame, TextMatch, WindowInfo};

/// A rectangle in points, top-left origin. Screen-global or window-local
/// depending on the function that produced it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScreenRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Where the capture tab is anchored on the game window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TabAnchor {
    Corner,
    Center,
    CenterTucked,
}

pub const TAB_INSET_PT: f64 = 12.0;
pub const TAB_COLLAPSED_PT: (f64, f64) = (120.0, 28.0);
pub const TAB_EXPANDED_PT: (f64, f64) = (360.0, 220.0);
pub const TAB_TUCKED_PT: (f64, f64) = (120.0, 8.0);
pub const SHIELD_PAD_PT: (f64, f64) = (16.0, 10.0);
/// Big enough for the shield's message and Skip button, whatever the label width.
pub const SHIELD_MIN_PT: (f64, f64) = (240.0, 44.0);

/// Screen rect for the capture tab.
pub fn tab_rect(game: &WindowInfo, anchor: TabAnchor, expanded: bool) -> ScreenRect {
    let (gx, gy) = (f64::from(game.x), f64::from(game.y));
    let (gw, gh) = (f64::from(game.width), f64::from(game.height));
    let (width, height) = match (anchor, expanded) {
        (_, true) => TAB_EXPANDED_PT,
        (TabAnchor::CenterTucked, false) => TAB_TUCKED_PT,
        (_, false) => TAB_COLLAPSED_PT,
    };
    let bottom = gy + gh;
    let center_x = gx + (gw - width) / 2.0;
    match anchor {
        TabAnchor::Corner => ScreenRect {
            x: gx + gw - TAB_INSET_PT - width,
            y: bottom - TAB_INSET_PT - height,
            width,
            height,
        },
        TabAnchor::Center => ScreenRect { x: center_x, y: bottom - TAB_INSET_PT - height, width, height },
        TabAnchor::CenterTucked => ScreenRect { x: center_x, y: bottom - height, width, height },
    }
}

/// Window-local shield rect for an OCR'd Continue label: padded, at least
/// `SHIELD_MIN_PT`, centered on the label.
pub fn shield_rect(game: &WindowInfo, frame: &Frame, m: &TextMatch) -> ScreenRect {
    let scale = f64::from(frame_to_point_scale(frame.width, game.width));
    let (lx, ly) = (f64::from(m.x) / scale, f64::from(m.y) / scale);
    let (lw, lh) = (f64::from(m.width) / scale, f64::from(m.height) / scale);
    let width = (lw + 2.0 * SHIELD_PAD_PT.0).max(SHIELD_MIN_PT.0);
    let height = (lh + 2.0 * SHIELD_PAD_PT.1).max(SHIELD_MIN_PT.1);
    ScreenRect {
        x: lx + lw / 2.0 - width / 2.0,
        y: ly + lh / 2.0 - height / 2.0,
        width,
        height,
    }
}

/// Offset a window-local rect by the game window origin.
pub fn to_screen(game: &WindowInfo, local: ScreenRect) -> ScreenRect {
    ScreenRect { x: local.x + f64::from(game.x), y: local.y + f64::from(game.y), ..local }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game() -> WindowInfo {
        WindowInfo { title: "Pokemon TCG Live".into(), x: 100, y: 50, width: 1280, height: 748 }
    }

    #[test]
    fn corner_tab_sits_inset_from_bottom_right() {
        let r = tab_rect(&game(), TabAnchor::Corner, false);
        assert_eq!(r, ScreenRect { x: 1248.0, y: 758.0, width: 120.0, height: 28.0 });
    }

    #[test]
    fn expanded_corner_tab_grows_up_and_left() {
        let collapsed = tab_rect(&game(), TabAnchor::Corner, false);
        let expanded = tab_rect(&game(), TabAnchor::Corner, true);
        assert_eq!(expanded.width, 360.0);
        assert_eq!(expanded.height, 220.0);
        assert_eq!(expanded.x + expanded.width, collapsed.x + collapsed.width);
        assert_eq!(expanded.y + expanded.height, collapsed.y + collapsed.height);
    }

    #[test]
    fn collapsed_center_tab_sits_below_the_battle_log_region() {
        let g = game();
        let r = tab_rect(&g, TabAnchor::Center, false);
        assert_eq!(r.x, 680.0);
        let top_frac = (r.y - f64::from(g.y)) / f64::from(g.height);
        assert!(top_frac > f64::from(crate::buttons::battle_log_region().y1), "tab top {top_frac} must be below the Battle Log tab");
    }

    #[test]
    fn tucked_tab_is_a_sliver_flush_with_the_bottom() {
        let r = tab_rect(&game(), TabAnchor::CenterTucked, false);
        assert_eq!(r, ScreenRect { x: 680.0, y: 790.0, width: 120.0, height: 8.0 });
    }

    #[test]
    fn shield_divides_retina_scale_and_enforces_minimum() {
        let frame = Frame { width: 2560, height: 1496, rgba: Vec::new() };
        let m = TextMatch { text: "Continue".into(), x: 2000, y: 1300, width: 200, height: 40 };
        assert_eq!(shield_rect(&game(), &frame, &m), ScreenRect { x: 930.0, y: 638.0, width: 240.0, height: 44.0 });
    }

    #[test]
    fn shield_is_identical_at_1x() {
        let frame = Frame { width: 1280, height: 748, rgba: Vec::new() };
        let m = TextMatch { text: "Continue".into(), x: 1000, y: 650, width: 100, height: 20 };
        assert_eq!(shield_rect(&game(), &frame, &m), ScreenRect { x: 930.0, y: 638.0, width: 240.0, height: 44.0 });
    }

    #[test]
    fn shield_pads_a_wide_label_beyond_the_minimum() {
        let frame = Frame { width: 1280, height: 748, rgba: Vec::new() };
        let m = TextMatch { text: "Fortfahren".into(), x: 1000, y: 650, width: 300, height: 30 };
        assert_eq!(shield_rect(&game(), &frame, &m), ScreenRect { x: 984.0, y: 640.0, width: 332.0, height: 50.0 });
    }

    #[test]
    fn to_screen_adds_the_window_origin() {
        let local = ScreenRect { x: 10.0, y: 20.0, width: 30.0, height: 40.0 };
        assert_eq!(to_screen(&game(), local), ScreenRect { x: 110.0, y: 70.0, width: 30.0, height: 40.0 });
    }
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet overlay_geometry
# Expected: 8 passed
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): add overlay geometry for the capture tab and Continue shield"
```

---

## Task 2: Adding the overlay state machine

**Files:** `RS/src/overlay_state.rs` (new), `RS/src/lib.rs`

### Edit 2.1: register the module
**File:** `RS/src/lib.rs`
old_str:
```
pub mod overlay_geometry;
pub mod platform;
```
new_str:
```
pub mod overlay_geometry;
pub mod overlay_state;
pub mod platform;
```

### Edit 2.2: new file `RS/src/overlay_state.rs`
```rust
//! Overlay state machine. Pure — no side effects.

use crate::overlay_geometry::{ScreenRect, TabAnchor};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShieldStatus {
    Up,
    Saved,
    Dismissed,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum OverlayState {
    Stopped,
    PermissionRequired,
    NoWindow,
    InMatch,
    /// `continue_rect` is window-local, so the shield follows window moves.
    Results { shield: ShieldStatus, continue_rect: Option<ScreenRect> },
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum OverlayEvent {
    Started,
    Stopped,
    PermissionDenied,
    WindowFound,
    WindowLost,
    ResultsDetected,
    ContinueLocated(ScreenRect),
    ResultsGone,
    LogSaved,
    Dismissed,
}

/// Advance the overlay state machine. Unlisted (state, event) pairs are no-ops.
pub fn transition(state: OverlayState, event: OverlayEvent) -> OverlayState {
    use OverlayEvent as E;
    use OverlayState as S;
    match (state, event) {
        (_, E::Stopped) => S::Stopped,
        (S::Stopped, E::Started) => S::NoWindow,
        (S::Stopped, _) => S::Stopped,
        (_, E::PermissionDenied) => S::PermissionRequired,
        (S::PermissionRequired | S::NoWindow, E::WindowFound) => S::InMatch,
        (S::PermissionRequired | S::InMatch | S::Results { .. }, E::WindowLost) => S::NoWindow,
        (S::InMatch, E::ResultsDetected) => S::Results { shield: ShieldStatus::Up, continue_rect: None },
        (S::Results { shield, .. }, E::ContinueLocated(rect)) => S::Results { shield, continue_rect: Some(rect) },
        (S::Results { shield: ShieldStatus::Up | ShieldStatus::Dismissed, continue_rect }, E::LogSaved) => {
            S::Results { shield: ShieldStatus::Saved, continue_rect }
        }
        (S::Results { shield: ShieldStatus::Up, continue_rect }, E::Dismissed) => {
            S::Results { shield: ShieldStatus::Dismissed, continue_rect }
        }
        (S::Results { .. }, E::ResultsGone) => S::InMatch,
        (s, _) => s,
    }
}

impl OverlayState {
    /// Where the capture tab goes, or `None` when it is hidden.
    pub fn tab_anchor(&self) -> Option<TabAnchor> {
        match self {
            OverlayState::InMatch => Some(TabAnchor::Corner),
            OverlayState::Results { shield: ShieldStatus::Saved, .. } => Some(TabAnchor::CenterTucked),
            OverlayState::Results { .. } => Some(TabAnchor::Center),
            _ => None,
        }
    }

    /// The window-local shield rect, or `None` when the shield is hidden.
    pub fn shield_rect(&self) -> Option<ScreenRect> {
        match self {
            OverlayState::Results { shield: ShieldStatus::Up, continue_rect: Some(rect) } => Some(*rect),
            _ => None,
        }
    }

    /// Stable name shared with the UI (`capture-status`, `overlay://state`, `get_capture_state`).
    pub fn name(&self) -> &'static str {
        match self {
            OverlayState::Stopped => "Stopped",
            OverlayState::PermissionRequired => "PermissionRequired",
            OverlayState::NoWindow => "NoWindow",
            OverlayState::InMatch => "InMatch",
            OverlayState::Results { shield: ShieldStatus::Up, .. } => "Results",
            OverlayState::Results { shield: ShieldStatus::Saved, .. } => "Saved",
            OverlayState::Results { shield: ShieldStatus::Dismissed, .. } => "Dismissed",
        }
    }
}

impl std::fmt::Display for OverlayState {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.name())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use OverlayEvent as E;
    use OverlayState as S;

    const RECT: ScreenRect = ScreenRect { x: 1.0, y: 2.0, width: 240.0, height: 44.0 };
    const UP: S = S::Results { shield: ShieldStatus::Up, continue_rect: None };
    const UP_LOCATED: S = S::Results { shield: ShieldStatus::Up, continue_rect: Some(RECT) };

    #[test]
    fn starts_into_no_window() {
        assert_eq!(transition(S::Stopped, E::Started), S::NoWindow);
    }

    #[test]
    fn stopped_ignores_everything_but_started() {
        for e in [E::WindowFound, E::ResultsDetected, E::LogSaved, E::PermissionDenied] {
            assert_eq!(transition(S::Stopped, e), S::Stopped);
        }
    }

    #[test]
    fn stop_wins_from_any_state() {
        for s in [S::NoWindow, S::InMatch, UP_LOCATED, S::PermissionRequired] {
            assert_eq!(transition(s, E::Stopped), S::Stopped);
        }
    }

    #[test]
    fn permission_denied_from_any_running_state() {
        for s in [S::NoWindow, S::InMatch, UP_LOCATED] {
            assert_eq!(transition(s, E::PermissionDenied), S::PermissionRequired);
        }
    }

    #[test]
    fn window_found_enters_the_match() {
        assert_eq!(transition(S::NoWindow, E::WindowFound), S::InMatch);
        assert_eq!(transition(S::PermissionRequired, E::WindowFound), S::InMatch);
        assert_eq!(transition(UP_LOCATED, E::WindowFound), UP_LOCATED);
    }

    #[test]
    fn window_lost_returns_to_no_window() {
        for s in [S::PermissionRequired, S::InMatch, UP_LOCATED] {
            assert_eq!(transition(s, E::WindowLost), S::NoWindow);
        }
    }

    #[test]
    fn results_raise_the_shield_then_locate_continue() {
        let s = transition(S::InMatch, E::ResultsDetected);
        assert_eq!(s, UP);
        assert_eq!(transition(s, E::ContinueLocated(RECT)), UP_LOCATED);
    }

    #[test]
    fn saving_or_dismissing_lowers_the_shield() {
        let saved = transition(UP_LOCATED, E::LogSaved);
        assert_eq!(saved, S::Results { shield: ShieldStatus::Saved, continue_rect: Some(RECT) });
        let dismissed = transition(UP_LOCATED, E::Dismissed);
        assert_eq!(dismissed, S::Results { shield: ShieldStatus::Dismissed, continue_rect: Some(RECT) });
        assert_eq!(transition(dismissed, E::LogSaved), saved);
        assert_eq!(transition(saved, E::Dismissed), saved);
    }

    #[test]
    fn results_gone_returns_to_the_match() {
        assert_eq!(transition(UP_LOCATED, E::ResultsGone), S::InMatch);
    }

    #[test]
    fn saving_mid_match_changes_nothing() {
        assert_eq!(transition(S::InMatch, E::LogSaved), S::InMatch);
        assert_eq!(transition(S::InMatch, E::Dismissed), S::InMatch);
    }

    #[test]
    fn anchors_and_shield_follow_the_state() {
        assert_eq!(S::NoWindow.tab_anchor(), None);
        assert_eq!(S::InMatch.tab_anchor(), Some(TabAnchor::Corner));
        assert_eq!(UP.tab_anchor(), Some(TabAnchor::Center));
        assert_eq!(UP.shield_rect(), None);
        assert_eq!(UP_LOCATED.shield_rect(), Some(RECT));
        let saved = transition(UP_LOCATED, E::LogSaved);
        assert_eq!(saved.tab_anchor(), Some(TabAnchor::CenterTucked));
        assert_eq!(saved.shield_rect(), None);
        assert_eq!(transition(UP_LOCATED, E::Dismissed).shield_rect(), None);
    }

    #[test]
    fn names_are_stable() {
        assert_eq!(S::InMatch.to_string(), "InMatch");
        assert_eq!(UP.name(), "Results");
        assert_eq!(transition(UP, E::LogSaved).name(), "Saved");
        assert_eq!(transition(UP, E::Dismissed).name(), "Dismissed");
    }
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet overlay_state
# Expected: 12 passed
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): add the overlay state machine"
```

---

## Task 3: Adding results tracking

**Files:** `RS/src/detection.rs` (new), `RS/src/lib.rs`

### Edit 3.1: register the module
**File:** `RS/src/lib.rs`
old_str:
```
pub mod dedupe;
pub mod engine;
```
new_str:
```
pub mod dedupe;
pub mod detection;
pub mod engine;
```

### Edit 3.2: new file `RS/src/detection.rs`
```rust
//! Read-only results-screen detection.

/// Consecutive polls with neither signal before results count as gone.
pub const RESULTS_CLEAR_POLLS: u32 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResultsChange {
    Appeared,
    Gone,
    Unchanged,
}

/// Debounces the results screen's presence across polls. Pure.
#[derive(Debug, Default)]
pub struct ResultsTracker {
    present: bool,
    clear_polls: u32,
}

impl ResultsTracker {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn is_present(&self) -> bool {
        self.present
    }

    /// Only the results-screen tab can make results appear; the drawer can also
    /// open mid-match, so it only keeps already-present results alive (opening it
    /// to Export can hide the tab).
    pub fn observe(&mut self, tab_visible: bool, drawer_open: bool) -> ResultsChange {
        if tab_visible || (self.present && drawer_open) {
            self.clear_polls = 0;
            if self.present {
                return ResultsChange::Unchanged;
            }
            self.present = true;
            return ResultsChange::Appeared;
        }
        if !self.present {
            return ResultsChange::Unchanged;
        }
        self.clear_polls += 1;
        if self.clear_polls >= RESULTS_CLEAR_POLLS {
            *self = Self::default();
            return ResultsChange::Gone;
        }
        ResultsChange::Unchanged
    }

    pub fn reset(&mut self) {
        *self = Self::default();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tab_makes_results_appear_once() {
        let mut t = ResultsTracker::new();
        assert_eq!(t.observe(true, false), ResultsChange::Appeared);
        assert_eq!(t.observe(true, false), ResultsChange::Unchanged);
        assert!(t.is_present());
    }

    #[test]
    fn drawer_alone_never_raises_results() {
        let mut t = ResultsTracker::new();
        assert_eq!(t.observe(false, true), ResultsChange::Unchanged);
        assert!(!t.is_present());
    }

    #[test]
    fn drawer_keeps_present_results_alive() {
        let mut t = ResultsTracker::new();
        t.observe(true, false);
        for _ in 0..10 {
            assert_eq!(t.observe(false, true), ResultsChange::Unchanged);
        }
        assert!(t.is_present());
    }

    #[test]
    fn results_go_after_three_clear_polls() {
        let mut t = ResultsTracker::new();
        t.observe(true, false);
        assert_eq!(t.observe(false, false), ResultsChange::Unchanged);
        assert_eq!(t.observe(false, false), ResultsChange::Unchanged);
        assert_eq!(t.observe(false, false), ResultsChange::Gone);
        assert!(!t.is_present());
    }

    #[test]
    fn a_hit_resets_the_clear_count() {
        let mut t = ResultsTracker::new();
        t.observe(true, false);
        t.observe(false, false);
        t.observe(false, false);
        t.observe(false, true);
        assert_eq!(t.observe(false, false), ResultsChange::Unchanged);
        assert_eq!(t.observe(false, false), ResultsChange::Unchanged);
        assert_eq!(t.observe(false, false), ResultsChange::Gone);
    }

    #[test]
    fn reset_forgets_presence() {
        let mut t = ResultsTracker::new();
        t.observe(true, false);
        t.reset();
        assert!(!t.is_present());
        assert_eq!(t.observe(true, false), ResultsChange::Appeared);
    }
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet detection
# Expected: 6 passed
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): add debounced results-screen tracking"
```

---

## Task 4: Adding the OCR results probe

**Files:** `RS/src/detection.rs`

### Edit 4.1: probe imports
**File:** `RS/src/detection.rs`
old_str:
```
//! Read-only results-screen detection.

/// Consecutive polls with neither signal before results count as gone.
```
new_str:
```
//! Read-only results-screen detection.

use crate::buttons::{battle_log_needles, battle_log_region, continue_needles, drawer_title_region};
use crate::coords::crop_frame;
use crate::ports::{Frame, TextMatch, TextRecognizer};

/// Consecutive polls with neither signal before results count as gone.
```

### Edit 4.2: probe trait + OCR implementation
**File:** `RS/src/detection.rs`
old_str:
```
    pub fn reset(&mut self) {
        *self = Self::default();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
```
new_str:
```
    pub fn reset(&mut self) {
        *self = Self::default();
    }
}

/// What the engine needs to know about one captured frame.
pub trait ResultsProbe {
    /// The results-screen Battle Log tab is visible.
    fn tab_visible(&self, frame: &Frame, full_sweep: bool) -> bool;
    /// The Battle Log drawer is open (its title shows at the top).
    fn drawer_open(&self, frame: &Frame) -> bool;
    /// The results screen's Continue label, in frame pixels.
    fn find_continue(&self, frame: &Frame) -> Option<TextMatch>;
}

/// `ResultsProbe` backed by OCR on cropped regions of the frame.
pub struct OcrResultsProbe<T: TextRecognizer> {
    ocr: T,
}

impl<T: TextRecognizer> OcrResultsProbe<T> {
    pub fn new(ocr: T) -> Self {
        Self { ocr }
    }

    fn region_has_battle_log(&self, frame: &Frame, region: crate::coords::RelativeRect) -> bool {
        crop_frame(frame, region)
            .map(|crop| !self.ocr.find_text(&crop.frame, &battle_log_needles()).is_empty())
            .unwrap_or(false)
    }
}

impl<T: TextRecognizer> ResultsProbe for OcrResultsProbe<T> {
    fn tab_visible(&self, frame: &Frame, full_sweep: bool) -> bool {
        if full_sweep {
            // Safety net in case the tab ever renders outside its measured region.
            return self
                .ocr
                .find_text(frame, &battle_log_needles())
                .iter()
                .any(|m| is_results_screen_tab(m, frame));
        }
        self.region_has_battle_log(frame, battle_log_region())
    }

    fn drawer_open(&self, frame: &Frame) -> bool {
        self.region_has_battle_log(frame, drawer_title_region())
    }

    fn find_continue(&self, frame: &Frame) -> Option<TextMatch> {
        self.ocr.find_text(frame, &continue_needles()).into_iter().next()
    }
}

/// Whether a "BATTLE LOG" match is the results-screen tab (bottom band, y≈81%)
/// rather than the open drawer's own header tab (top, y≈6%).
pub fn is_results_screen_tab(m: &TextMatch, frame: &Frame) -> bool {
    if frame.height == 0 {
        return true;
    }
    let center_y = m.y as f32 + m.height as f32 / 2.0;
    center_y >= frame.height as f32 * 0.40
}

#[cfg(test)]
mod tests {
    use super::*;

    struct FixedOcr(Vec<TextMatch>);

    impl TextRecognizer for FixedOcr {
        fn find_text(&self, _frame: &Frame, _needles: &[String]) -> Vec<TextMatch> {
            self.0.clone()
        }

        fn find_text_containing(&self, _frame: &Frame, _needles: &[String]) -> Vec<TextMatch> {
            Vec::new()
        }
    }

    fn frame() -> Frame {
        Frame { width: 256, height: 150, rgba: vec![0u8; 256 * 150 * 4] }
    }

    fn label(text: &str, y: u32) -> TextMatch {
        TextMatch { text: text.into(), x: 100, y, width: 20, height: 4 }
    }

    #[test]
    fn region_hit_means_tab_visible() {
        assert!(OcrResultsProbe::new(FixedOcr(vec![label("Battle Log", 3)])).tab_visible(&frame(), false));
        assert!(!OcrResultsProbe::new(FixedOcr(Vec::new())).tab_visible(&frame(), false));
    }

    #[test]
    fn full_sweep_rejects_the_drawer_header_tab() {
        assert!(!OcrResultsProbe::new(FixedOcr(vec![label("Battle Log", 5)])).tab_visible(&frame(), true));
        assert!(OcrResultsProbe::new(FixedOcr(vec![label("Battle Log", 120)])).tab_visible(&frame(), true));
    }

    #[test]
    fn drawer_title_means_drawer_open() {
        assert!(OcrResultsProbe::new(FixedOcr(vec![label("Battle Log", 3)])).drawer_open(&frame()));
        assert!(!OcrResultsProbe::new(FixedOcr(Vec::new())).drawer_open(&frame()));
    }

    #[test]
    fn find_continue_returns_the_first_match() {
        let probe = OcrResultsProbe::new(FixedOcr(vec![label("Continue", 130), label("Continue", 10)]));
        assert_eq!(probe.find_continue(&frame()).map(|m| m.y), Some(130));
    }

    #[test]
    fn accepts_results_screen_tab_rejects_drawer_tab() {
        let frame = Frame { width: 2560, height: 1496, rgba: Vec::new() };
        let results = TextMatch { text: "BATTLE LOG".into(), x: 1223, y: 1215, width: 114, height: 18 };
        assert!(is_results_screen_tab(&results, &frame));
        let drawer = TextMatch { text: "BATTLE LOG".into(), x: 2072, y: 92, width: 201, height: 38 };
        assert!(!is_results_screen_tab(&drawer, &frame));
    }

    #[test]
    fn degenerate_frame_accepts_anywhere() {
        let frame = Frame { width: 2560, height: 0, rgba: Vec::new() };
        let m = TextMatch { text: "BATTLE LOG".into(), x: 0, y: 0, width: 10, height: 10 };
        assert!(is_results_screen_tab(&m, &frame));
    }
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet detection
# Expected: 12 passed
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): add an OCR-backed results probe"
```

---

## Task 5: Adding the log sink

**Files:** `RS/src/sink.rs` (new), `RS/src/lib.rs`, `RS/Cargo.toml`

### Edit 5.1: add `thiserror`
**File:** `RS/Cargo.toml`
old_str:
```
serde_json = "1"
sha2 = "0.10"
```
new_str:
```
serde_json = "1"
sha2 = "0.10"
thiserror = "2"
```

### Edit 5.2: register the module
**File:** `RS/src/lib.rs`
old_str:
```
pub mod settings;
pub mod state;
```
new_str:
```
pub mod settings;
pub mod sink;
pub mod state;
```

### Edit 5.3: new file `RS/src/sink.rs`
```rust
//! Validates and saves a battle log pasted into the capture tab.

use std::sync::Mutex;

use serde::{Serialize, Serializer};

use crate::dedupe::SeenHashes;
use crate::gate::looks_like_battle_log;
use crate::ports::LogStore;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SubmitOutcome {
    Saved { path: String },
    AlreadySaved,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SubmitError {
    #[error("That doesn't look like a PTCG Live battle log.")]
    NotABattleLog,
    #[error("Couldn't save the log: {0}")]
    Store(String),
}

// Tauri hands command errors to the UI; send the display string.
impl Serialize for SubmitError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

pub trait LogSink: Send + Sync {
    fn submit(&self, text: &str) -> Result<SubmitOutcome, SubmitError>;
}

/// Saves through a `LogStore`, skipping logs already saved this session.
pub struct StoreLogSink<S: LogStore> {
    store: S,
    seen: Mutex<SeenHashes>,
}

impl<S: LogStore> StoreLogSink<S> {
    pub fn new(store: S) -> Self {
        Self { store, seen: Mutex::new(SeenHashes::new()) }
    }
}

impl<S: LogStore + Send + Sync> LogSink for StoreLogSink<S> {
    fn submit(&self, text: &str) -> Result<SubmitOutcome, SubmitError> {
        let key = text.trim();
        if !looks_like_battle_log(key) {
            return Err(SubmitError::NotABattleLog);
        }
        let mut seen = self.seen.lock().map_err(|e| SubmitError::Store(e.to_string()))?;
        if !seen.is_new(key) {
            return Ok(SubmitOutcome::AlreadySaved);
        }
        let path = self.store.save(text).map_err(SubmitError::Store)?;
        seen.insert(key);
        Ok(SubmitOutcome::Saved { path })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LOG: &str = "Setup\ncdierkens drew 7 cards for the opening hand.\n- 7 drawn cards.\n\ncdierkens's Turn\ncdierkens drew a card.\n";

    #[derive(Default)]
    struct MemStore {
        saved: Mutex<Vec<String>>,
        fail: bool,
    }

    impl LogStore for MemStore {
        fn save(&self, text: &str) -> Result<String, String> {
            if self.fail {
                return Err("disk full".into());
            }
            let mut saved = self.saved.lock().unwrap();
            saved.push(text.to_string());
            Ok(format!("/logs/{}.txt", saved.len()))
        }
    }

    #[test]
    fn rejects_text_that_is_not_a_battle_log() {
        let sink = StoreLogSink::new(MemStore::default());
        assert_eq!(sink.submit("hello"), Err(SubmitError::NotABattleLog));
    }

    #[test]
    fn saves_a_new_log() {
        let sink = StoreLogSink::new(MemStore::default());
        assert_eq!(sink.submit(LOG), Ok(SubmitOutcome::Saved { path: "/logs/1.txt".into() }));
    }

    #[test]
    fn a_repeat_paste_is_already_saved() {
        let sink = StoreLogSink::new(MemStore::default());
        sink.submit(LOG).unwrap();
        assert_eq!(sink.submit(&format!("  {LOG}\n\n")), Ok(SubmitOutcome::AlreadySaved));
        assert_eq!(sink.store.saved.lock().unwrap().len(), 1);
    }

    #[test]
    fn a_failed_save_can_be_retried() {
        let failing = StoreLogSink::new(MemStore { fail: true, ..MemStore::default() });
        assert_eq!(failing.submit(LOG), Err(SubmitError::Store("disk full".into())));
        assert!(failing.seen.lock().unwrap().is_new(LOG.trim()));
    }

    #[test]
    fn serializes_for_the_ui() {
        assert_eq!(
            serde_json::to_value(SubmitOutcome::Saved { path: "/x".into() }).unwrap(),
            serde_json::json!({ "kind": "saved", "path": "/x" })
        );
        assert_eq!(serde_json::to_value(SubmitOutcome::AlreadySaved).unwrap(), serde_json::json!({ "kind": "alreadySaved" }));
        assert_eq!(
            serde_json::to_value(SubmitError::NotABattleLog).unwrap(),
            serde_json::json!("That doesn't look like a PTCG Live battle log.")
        );
    }
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet sink
# Expected: 5 passed
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): add a validating, deduping log sink"
```

---

## Task 6: Adding the OverlayPresenter port

**Files:** `RS/src/ports.rs`

### Edit 6.1: geometry import
**File:** `RS/src/ports.rs`
old_str:
```
use crate::coords::{Point, RelativeRect};
```
new_str:
```
use crate::coords::{Point, RelativeRect};
use crate::overlay_geometry::{ScreenRect, TabAnchor};
```

### Edit 6.2: error + trait
**File:** `RS/src/ports.rs`
old_str:
```
pub trait LogStore {
    /// Save the battle-log text, returning the written file path on success.
    fn save(&self, text: &str) -> Result<String, String>;
}
```
new_str:
```
pub trait LogStore {
    /// Save the battle-log text, returning the written file path on success.
    fn save(&self, text: &str) -> Result<String, String>;
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum OverlayError {
    #[error("overlay window `{label}` is unavailable")]
    WindowUnavailable { label: &'static str },
    #[error("overlay window `{label}` failed: {reason}")]
    Window { label: &'static str, reason: String },
}

/// Shows, moves, and hides the capture tab and Continue shield windows.
pub trait OverlayPresenter: Send + Sync {
    fn show_tab(&self, game: &WindowInfo, anchor: TabAnchor) -> Result<(), OverlayError>;
    /// Resize the tab for its expanded/collapsed content at its current anchor.
    fn set_tab_expanded(&self, expanded: bool) -> Result<(), OverlayError>;
    fn hide_tab(&self) -> Result<(), OverlayError>;
    /// `local` is window-local; the presenter offsets it by the game origin.
    fn show_shield(&self, game: &WindowInfo, local: ScreenRect) -> Result<(), OverlayError>;
    fn hide_shield(&self) -> Result<(), OverlayError>;
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet
# Expected: all pass (compile check; no new tests)
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): add the OverlayPresenter port"
```

---

## Task 7: Implementing the Tauri overlay presenter

**Files:** `RS/Cargo.toml`, `RS/tauri.conf.json`, `RS/capabilities/default.json`,
`RS/src/platform/mod.rs`, `RS/src/platform/overlay.rs` (new)

No unit tests (platform glue); verified by compile here and manually in Task 15.

### Edit 7.1: enable transparent windows
**File:** `RS/Cargo.toml`
old_str:
```
tauri = { version = "2", features = [] }
```
new_str:
```
tauri = { version = "2", features = ["macos-private-api"] }
```

### Edit 7.2: AppKit for window level / collection behaviour
**File:** `RS/Cargo.toml`
old_str:
```
objc2-core-graphics = "0.3.2"
```
new_str:
```
objc2-core-graphics = "0.3.2"
objc2-app-kit = { version = "0.3.2", default-features = false, features = ["std", "NSResponder", "NSWindow"] }
```

### Edit 7.3: config flag that must match the cargo feature
**File:** `RS/tauri.conf.json`
old_str:
```
  "app": {
    "windows": [
```
new_str:
```
  "app": {
    "macOSPrivateApi": true,
    "windows": [
```

### Edit 7.4: grant core permissions to the overlay windows
**File:** `RS/capabilities/default.json`
old_str:
```
  "windows": ["main"],
```
new_str:
```
  "windows": ["main", "capture-tab", "continue-shield"],
```

### Edit 7.5: register the module
**File:** `RS/src/platform/mod.rs`
old_str:
```
pub mod ocr;
pub mod permission;
```
new_str:
```
pub mod ocr;
pub mod overlay;
pub mod permission;
```

### Edit 7.6: new file `RS/src/platform/overlay.rs`
```rust
//! Tauri-backed overlay windows: the capture tab and the Continue shield.

use std::sync::Mutex;

use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::overlay_geometry::{tab_rect, to_screen, ScreenRect, TabAnchor};
use crate::ports::{OverlayError, OverlayPresenter, WindowInfo};

pub const TAB_LABEL: &str = "capture-tab";
pub const SHIELD_LABEL: &str = "continue-shield";

pub struct TauriOverlayPresenter {
    app: AppHandle,
    tab_layout: Mutex<Option<(WindowInfo, TabAnchor)>>,
    expanded: Mutex<bool>,
}

impl TauriOverlayPresenter {
    /// Creates both overlay windows, hidden. Call from Tauri `setup`.
    pub fn new(app: &AppHandle) -> Result<Self, OverlayError> {
        build_overlay(app, TAB_LABEL)?;
        build_overlay(app, SHIELD_LABEL)?;
        Ok(Self { app: app.clone(), tab_layout: Mutex::new(None), expanded: Mutex::new(false) })
    }

    fn window(&self, label: &'static str) -> Result<WebviewWindow, OverlayError> {
        self.app.get_webview_window(label).ok_or(OverlayError::WindowUnavailable { label })
    }

    fn place(&self, label: &'static str, rect: ScreenRect) -> Result<(), OverlayError> {
        let window = self.window(label)?;
        let fail = |e: tauri::Error| OverlayError::Window { label, reason: e.to_string() };
        window.set_size(LogicalSize::new(rect.width, rect.height)).map_err(fail)?;
        window.set_position(LogicalPosition::new(rect.x, rect.y)).map_err(fail)?;
        window.show().map_err(fail)
    }

    fn hide(&self, label: &'static str) -> Result<(), OverlayError> {
        self.window(label)?.hide().map_err(|e| OverlayError::Window { label, reason: e.to_string() })
    }
}

fn poisoned(label: &'static str) -> OverlayError {
    OverlayError::Window { label, reason: "overlay state lock poisoned".into() }
}

impl OverlayPresenter for TauriOverlayPresenter {
    fn show_tab(&self, game: &WindowInfo, anchor: TabAnchor) -> Result<(), OverlayError> {
        let expanded = *self.expanded.lock().map_err(|_| poisoned(TAB_LABEL))?;
        *self.tab_layout.lock().map_err(|_| poisoned(TAB_LABEL))? = Some((game.clone(), anchor));
        self.place(TAB_LABEL, tab_rect(game, anchor, expanded))
    }

    fn set_tab_expanded(&self, expanded: bool) -> Result<(), OverlayError> {
        *self.expanded.lock().map_err(|_| poisoned(TAB_LABEL))? = expanded;
        let layout = self.tab_layout.lock().map_err(|_| poisoned(TAB_LABEL))?.clone();
        match layout {
            Some((game, anchor)) => self.place(TAB_LABEL, tab_rect(&game, anchor, expanded)),
            None => Ok(()),
        }
    }

    fn hide_tab(&self) -> Result<(), OverlayError> {
        *self.tab_layout.lock().map_err(|_| poisoned(TAB_LABEL))? = None;
        self.hide(TAB_LABEL)
    }

    fn show_shield(&self, game: &WindowInfo, local: ScreenRect) -> Result<(), OverlayError> {
        self.place(SHIELD_LABEL, to_screen(game, local))
    }

    fn hide_shield(&self) -> Result<(), OverlayError> {
        self.hide(SHIELD_LABEL)
    }
}

fn build_overlay(app: &AppHandle, label: &'static str) -> Result<(), OverlayError> {
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title(label)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .shadow(false)
        .resizable(false)
        .focused(false)
        .accept_first_mouse(true)
        .visible_on_all_workspaces(true)
        .visible(false)
        .build()
        .map_err(|e| OverlayError::Window { label, reason: e.to_string() })?;
    float_over_fullscreen(&window, label)
}

/// Raise above a fullscreen game: status-bar level, joins every Space, allowed
/// alongside fullscreen windows.
#[cfg(target_os = "macos")]
fn float_over_fullscreen(window: &WebviewWindow, label: &'static str) -> Result<(), OverlayError> {
    use objc2_app_kit::{NSStatusWindowLevel, NSWindow, NSWindowCollectionBehavior};

    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let Ok(ptr) = target.ns_window() else {
                return;
            };
            // SAFETY: Tauri returns this window's live NSWindow, and we are on the main thread.
            let ns_window: &NSWindow = unsafe { &*ptr.cast::<NSWindow>() };
            ns_window.setLevel(NSStatusWindowLevel);
            ns_window.setCollectionBehavior(
                ns_window.collectionBehavior()
                    | NSWindowCollectionBehavior::CanJoinAllSpaces
                    | NSWindowCollectionBehavior::FullScreenAuxiliary,
            );
        })
        .map_err(|e| OverlayError::Window { label, reason: e.to_string() })
}

#[cfg(not(target_os = "macos"))]
fn float_over_fullscreen(_window: &WebviewWindow, _label: &'static str) -> Result<(), OverlayError> {
    Ok(())
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet
# Expected: all pass (compile check)
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): add Tauri overlay windows for the tab and shield"
```

---

## Task 8: Rewriting the engine as detect-only and wiring commands

**Files (replaced whole):** `RS/src/engine.rs`, `RS/src/events.rs`, `RS/src/commands.rs`,
`RS/src/lib.rs`, `RS/src/platform/mod.rs`

After this task nothing references `state.rs`, `mode.rs`, `calibration.rs`, or
`platform/{input,clipboard,template}.rs`; they are deleted in Task 9.

### Edit 8.1: replace `RS/src/engine.rs` entirely
```rust
//! Overlay engine: watches the game window read-only and drives the capture
//! tab and Continue shield. It never sends input to the game.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tracing::{info, warn};

use crate::detection::{OcrResultsProbe, ResultsChange, ResultsProbe, ResultsTracker};
use crate::events::CaptureStatus;
use crate::overlay_geometry::{shield_rect, ScreenRect, TabAnchor};
use crate::overlay_state::{transition, OverlayEvent, OverlayState, ShieldStatus};
use crate::platform::frame::XcapFrameCapturer;
use crate::platform::ocr::VisionTextRecognizer;
use crate::platform::permission::ScreenRecordingAccess;
use crate::platform::window::XcapWindowProvider;
use crate::ports::{FrameCapturer, OverlayPresenter, ScreenCaptureAccess, WindowInfo, WindowProvider};

/// Poll cadence while the game window exists; fast enough to raise the shield
/// before the player reaches Continue.
const POLL_FAST_MS: u64 = 120;
const POLL_IDLE_MS: u64 = 1000;
const POLL_PERMISSION_MS: u64 = 5000;
/// Every Nth poll sweeps the whole frame for the results tab instead of its region.
const FULL_FRAME_SWEEP_EVERY: u32 = 15;
const CAPTURE_STATUS_EVENT: &str = "capture-status";
pub const OVERLAY_STATE_EVENT: &str = "overlay://state";

#[derive(Debug, Clone, Serialize)]
pub struct OverlayStatePayload {
    pub state: String,
}

/// Engine state between polls. Rendering is diffed so the presenter is only
/// called when the window, anchor, or shield rect actually changes.
#[derive(Debug)]
pub struct EngineCtx {
    pub state: OverlayState,
    tracker: ResultsTracker,
    polls: u32,
    rendered_tab: Option<(WindowInfo, TabAnchor)>,
    rendered_shield: Option<(WindowInfo, ScreenRect)>,
}

impl EngineCtx {
    pub fn new(state: OverlayState) -> Self {
        Self { state, tracker: ResultsTracker::new(), polls: 0, rendered_tab: None, rendered_shield: None }
    }

    pub fn apply(&mut self, event: OverlayEvent) {
        self.state = transition(self.state, event);
    }

    /// One read-only poll. Returns whether the game window was found.
    pub fn poll<P: OverlayPresenter + ?Sized>(
        &mut self,
        windows: &impl WindowProvider,
        frames: &impl FrameCapturer,
        probe: &impl ResultsProbe,
        presenter: &P,
    ) -> bool {
        let Some(window) = windows.find_game_window() else {
            self.apply(OverlayEvent::WindowLost);
            self.tracker.reset();
            self.render(None, presenter);
            return false;
        };
        self.apply(OverlayEvent::WindowFound);
        if let Some(frame) = frames.capture(&window) {
            self.polls = self.polls.wrapping_add(1);
            let full_sweep = self.polls % FULL_FRAME_SWEEP_EVERY == 0;
            let tab_visible = probe.tab_visible(&frame, full_sweep);
            // Only pay for the drawer OCR when it can matter.
            let drawer_open = !tab_visible && self.tracker.is_present() && probe.drawer_open(&frame);
            match self.tracker.observe(tab_visible, drawer_open) {
                ResultsChange::Appeared => self.apply(OverlayEvent::ResultsDetected),
                ResultsChange::Gone => self.apply(OverlayEvent::ResultsGone),
                ResultsChange::Unchanged => {}
            }
            if self.needs_continue() {
                if let Some(m) = probe.find_continue(&frame) {
                    self.apply(OverlayEvent::ContinueLocated(shield_rect(&window, &frame, &m)));
                }
            }
        }
        self.render(Some(&window), presenter);
        true
    }

    fn needs_continue(&self) -> bool {
        matches!(self.state, OverlayState::Results { shield: ShieldStatus::Up, continue_rect: None })
    }

    pub fn render<P: OverlayPresenter + ?Sized>(&mut self, window: Option<&WindowInfo>, presenter: &P) {
        let tab = window.zip(self.state.tab_anchor()).map(|(w, a)| (w.clone(), a));
        if tab != self.rendered_tab {
            let result = match &tab {
                Some((w, anchor)) => presenter.show_tab(w, *anchor),
                None => presenter.hide_tab(),
            };
            match result {
                Ok(()) => self.rendered_tab = tab,
                Err(e) => warn!("capture tab: {e}"),
            }
        }
        let shield = window.zip(self.state.shield_rect()).map(|(w, r)| (w.clone(), r));
        if shield != self.rendered_shield {
            let result = match &shield {
                Some((w, rect)) => presenter.show_shield(w, *rect),
                None => presenter.hide_shield(),
            };
            match result {
                Ok(()) => self.rendered_shield = shield,
                Err(e) => warn!("continue shield: {e}"),
            }
        }
    }
}

/// Background loop. `inbox` carries `LogSaved` / `Dismissed` from commands.
pub fn run(
    app: AppHandle,
    running: Arc<AtomicBool>,
    state_cell: Arc<Mutex<OverlayState>>,
    presenter: Arc<dyn OverlayPresenter>,
    inbox: Receiver<OverlayEvent>,
) {
    let windows = XcapWindowProvider::new(crate::title::GAME_TITLE_HINT);
    let frames = XcapFrameCapturer;
    let probe = OcrResultsProbe::new(VisionTextRecognizer);
    let screen_access = ScreenRecordingAccess;
    let mut permission_requested = false;
    let mut ctx = EngineCtx::new(OverlayState::Stopped);
    let mut published: Option<OverlayState> = None;

    loop {
        while let Ok(event) = inbox.try_recv() {
            ctx.apply(event);
        }
        let mut window_present = false;
        if !running.load(Ordering::Relaxed) {
            ctx.apply(OverlayEvent::Stopped);
            ctx.render(None, presenter.as_ref());
        } else {
            ctx.apply(OverlayEvent::Started);
            if screen_access.is_authorized() {
                permission_requested = false;
                window_present = ctx.poll(&windows, &frames, &probe, presenter.as_ref());
            } else {
                if !permission_requested {
                    screen_access.request();
                    permission_requested = true;
                }
                ctx.apply(OverlayEvent::PermissionDenied);
                ctx.render(None, presenter.as_ref());
            }
        }
        publish(&app, &state_cell, &mut published, ctx.state);
        let sleep_ms = if window_present {
            POLL_FAST_MS
        } else if ctx.state == OverlayState::PermissionRequired {
            POLL_PERMISSION_MS
        } else {
            POLL_IDLE_MS
        };
        std::thread::sleep(Duration::from_millis(sleep_ms));
    }
}

fn publish(app: &AppHandle, state_cell: &Mutex<OverlayState>, published: &mut Option<OverlayState>, state: OverlayState) {
    if let Ok(mut cell) = state_cell.lock() {
        *cell = state;
    }
    if *published == Some(state) {
        return;
    }
    *published = Some(state);
    let status = CaptureStatus::new(state, status_message(state), None);
    info!(state = %status.state, "{}", status.message);
    if let Err(e) = app.emit(CAPTURE_STATUS_EVENT, &status) {
        warn!("failed to emit capture status: {e}");
    }
    if let Err(e) = app.emit(OVERLAY_STATE_EVENT, OverlayStatePayload { state: state.name().to_string() }) {
        warn!("failed to emit overlay state: {e}");
    }
}

fn status_message(state: OverlayState) -> &'static str {
    match state {
        OverlayState::Stopped => "Capture stopped",
        OverlayState::PermissionRequired => "Screen Recording permission required",
        OverlayState::NoWindow => "Waiting for the game window",
        OverlayState::InMatch => "Watching for the results screen",
        OverlayState::Results { shield: ShieldStatus::Up, .. } => "Results screen: save your battle log",
        OverlayState::Results { shield: ShieldStatus::Saved, .. } => "Battle log saved",
        OverlayState::Results { shield: ShieldStatus::Dismissed, .. } => "Shield skipped",
    }
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use super::*;
    use crate::ports::{Frame, OverlayError, TextMatch};

    struct FixedWindow(Option<WindowInfo>);

    impl WindowProvider for FixedWindow {
        fn find_game_window(&self) -> Option<WindowInfo> {
            self.0.clone()
        }
    }

    struct BlankFrames;

    impl FrameCapturer for BlankFrames {
        fn capture(&self, _window: &WindowInfo) -> Option<Frame> {
            Some(Frame { width: 2560, height: 1496, rgba: Vec::new() })
        }
    }

    #[derive(Default)]
    struct ScriptedProbe {
        tab: Cell<bool>,
        drawer: Cell<bool>,
        continue_label: Option<TextMatch>,
    }

    impl ResultsProbe for ScriptedProbe {
        fn tab_visible(&self, _frame: &Frame, _full_sweep: bool) -> bool {
            self.tab.get()
        }

        fn drawer_open(&self, _frame: &Frame) -> bool {
            self.drawer.get()
        }

        fn find_continue(&self, _frame: &Frame) -> Option<TextMatch> {
            self.continue_label.clone()
        }
    }

    #[derive(Default)]
    struct RecordingPresenter {
        calls: Mutex<Vec<String>>,
    }

    impl RecordingPresenter {
        fn record(&self, call: String) -> Result<(), OverlayError> {
            self.calls.lock().unwrap().push(call);
            Ok(())
        }

        fn calls(&self) -> Vec<String> {
            self.calls.lock().unwrap().clone()
        }
    }

    impl OverlayPresenter for RecordingPresenter {
        fn show_tab(&self, _game: &WindowInfo, anchor: TabAnchor) -> Result<(), OverlayError> {
            self.record(format!("show_tab {anchor:?}"))
        }

        fn set_tab_expanded(&self, expanded: bool) -> Result<(), OverlayError> {
            self.record(format!("expanded {expanded}"))
        }

        fn hide_tab(&self) -> Result<(), OverlayError> {
            self.record("hide_tab".into())
        }

        fn show_shield(&self, _game: &WindowInfo, local: ScreenRect) -> Result<(), OverlayError> {
            self.record(format!("show_shield {},{}", local.x, local.y))
        }

        fn hide_shield(&self) -> Result<(), OverlayError> {
            self.record("hide_shield".into())
        }
    }

    fn game() -> WindowInfo {
        WindowInfo { title: "Pokemon TCG Live".into(), x: 0, y: 0, width: 1280, height: 748 }
    }

    fn continue_label() -> Option<TextMatch> {
        Some(TextMatch { text: "Continue".into(), x: 2000, y: 1300, width: 200, height: 40 })
    }

    fn results_screen() -> ScriptedProbe {
        let probe = ScriptedProbe { continue_label: continue_label(), ..ScriptedProbe::default() };
        probe.tab.set(true);
        probe
    }

    #[test]
    fn match_shows_the_corner_tab() {
        let presenter = RecordingPresenter::default();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        assert!(ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &ScriptedProbe::default(), &presenter));
        assert_eq!(ctx.state, OverlayState::InMatch);
        assert_eq!(presenter.calls(), vec!["show_tab Corner"]);
    }

    #[test]
    fn results_raise_the_center_tab_and_shield() {
        let presenter = RecordingPresenter::default();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &results_screen(), &presenter);
        assert_eq!(ctx.state.name(), "Results");
        assert_eq!(presenter.calls(), vec!["show_tab Center", "show_shield 930,638"]);
    }

    #[test]
    fn repeated_polls_do_not_re_render() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        for _ in 0..5 {
            ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        }
        assert_eq!(presenter.calls().len(), 2);
    }

    #[test]
    fn open_drawer_keeps_the_shield_up() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        probe.tab.set(false);
        probe.drawer.set(true);
        for _ in 0..5 {
            ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        }
        assert_eq!(ctx.state.name(), "Results");
        assert!(ctx.state.shield_rect().is_some());
    }

    #[test]
    fn saving_lowers_the_shield_and_tucks_the_tab() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        ctx.apply(OverlayEvent::LogSaved);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        assert_eq!(presenter.calls()[2..], ["show_tab CenterTucked", "hide_shield"]);
    }

    #[test]
    fn results_gone_returns_the_tab_to_the_corner() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        probe.tab.set(false);
        for _ in 0..3 {
            ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        }
        assert_eq!(ctx.state, OverlayState::InMatch);
        assert_eq!(presenter.calls()[2..], ["show_tab Corner", "hide_shield"]);
    }

    #[test]
    fn unlocated_continue_shows_the_tab_without_a_shield() {
        let presenter = RecordingPresenter::default();
        let probe = ScriptedProbe::default();
        probe.tab.set(true);
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        assert_eq!(presenter.calls(), vec!["show_tab Center"]);
    }

    #[test]
    fn window_lost_hides_everything() {
        let presenter = RecordingPresenter::default();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &results_screen(), &presenter);
        assert!(!ctx.poll(&FixedWindow(None), &BlankFrames, &results_screen(), &presenter));
        assert_eq!(ctx.state, OverlayState::NoWindow);
        assert_eq!(presenter.calls()[2..], ["hide_tab", "hide_shield"]);
    }
}
```

### Edit 8.2: replace `RS/src/events.rs` entirely
```rust
use serde::Serialize;

use crate::overlay_state::OverlayState;

/// An overlay state change, emitted to the main window and logged.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureStatus {
    pub state: String,
    pub message: String,
    pub detail: Option<String>,
    pub ts: u64,
}

impl CaptureStatus {
    pub fn new(state: OverlayState, message: impl Into<String>, detail: Option<String>) -> Self {
        Self {
            state: state.name().to_string(),
            message: message.into(),
            detail,
            ts: now_millis(),
        }
    }
}

fn now_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_camel_case() {
        let status = CaptureStatus::new(OverlayState::InMatch, "Watching for the results screen", Some("detail".to_string()));
        let json = serde_json::to_value(status).unwrap();
        assert_eq!(json["state"], "InMatch");
        assert_eq!(json["message"], "Watching for the results screen");
        assert_eq!(json["detail"], "detail");
        assert!(json["ts"].is_u64());
    }

    #[test]
    fn detail_may_be_none() {
        let status = CaptureStatus::new(OverlayState::NoWindow, "Waiting", None);
        let json = serde_json::to_value(status).unwrap();
        assert!(json["detail"].is_null());
    }
}
```

### Edit 8.3: replace `RS/src/commands.rs` entirely
```rust
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex};

use tauri::State;

use crate::logs::{self, LogSummary};
use crate::overlay_state::{OverlayEvent, OverlayState};
use crate::ports::OverlayPresenter;
use crate::settings::{self, Settings};
use crate::sink::{LogSink, SubmitError, SubmitOutcome};

#[tauri::command]
pub fn get_settings() -> Settings {
    settings::load()
}

#[tauri::command]
pub fn save_settings(s: Settings) -> Result<(), String> {
    settings::save(&s)
}

#[tauri::command]
pub fn list_logs() -> Result<Vec<LogSummary>, String> {
    logs::list_logs(&PathBuf::from(&settings::load().output_dir))
}

#[tauri::command]
pub fn read_log(file_name: String) -> Result<String, String> {
    logs::read_log(&PathBuf::from(&settings::load().output_dir), &file_name)
}

#[tauri::command]
pub fn get_capture_running(running: State<'_, Arc<AtomicBool>>) -> bool {
    running.load(Ordering::Relaxed)
}

#[tauri::command]
pub fn set_capture_running(running: bool, flag: State<'_, Arc<AtomicBool>>) {
    flag.store(running, Ordering::Relaxed);
}

#[tauri::command]
pub fn get_capture_state(state: State<'_, Arc<Mutex<OverlayState>>>) -> String {
    match state.lock() {
        Ok(s) => s.name().to_string(),
        Err(_) => OverlayState::Stopped.name().to_string(),
    }
}

#[tauri::command]
pub fn submit_battle_log(
    text: String,
    sink: State<'_, Arc<dyn LogSink>>,
    events: State<'_, Sender<OverlayEvent>>,
) -> Result<SubmitOutcome, SubmitError> {
    let outcome = sink.submit(&text)?;
    // A closed channel means the engine thread has exited; the log is saved regardless.
    let _ = events.send(OverlayEvent::LogSaved);
    Ok(outcome)
}

#[tauri::command]
pub fn dismiss_shield(events: State<'_, Sender<OverlayEvent>>) {
    let _ = events.send(OverlayEvent::Dismissed);
}

#[tauri::command]
pub fn set_tab_expanded(expanded: bool, presenter: State<'_, Arc<dyn OverlayPresenter>>) -> Result<(), String> {
    presenter.set_tab_expanded(expanded).map_err(|e| e.to_string())
}
```

### Edit 8.4: replace `RS/src/lib.rs` entirely
```rust
pub mod buttons;
pub mod commands;
pub mod coords;
pub mod dedupe;
pub mod detection;
pub mod engine;
pub mod events;
pub mod gate;
pub mod logging;
pub mod logname;
pub mod logs;
pub mod overlay_geometry;
pub mod overlay_state;
pub mod platform;
pub mod ports;
pub mod settings;
pub mod sink;
pub mod title;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    use std::path::PathBuf;
    use std::sync::atomic::AtomicBool;
    use std::sync::{mpsc, Arc, Mutex};
    use tauri::Manager;

    use crate::overlay_state::OverlayState;
    use crate::platform::overlay::TauriOverlayPresenter;
    use crate::platform::store::FsLogStore;
    use crate::ports::OverlayPresenter;
    use crate::sink::{LogSink, StoreLogSink};

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::save_settings,
            commands::list_logs,
            commands::read_log,
            commands::get_capture_running,
            commands::set_capture_running,
            commands::get_capture_state,
            commands::submit_battle_log,
            commands::dismiss_shield,
            commands::set_tab_expanded,
        ])
        .setup(|app| {
            let guard = logging::init();
            app.manage(guard);
            let running = Arc::new(AtomicBool::new(true));
            app.manage(running.clone());
            let state_cell = Arc::new(Mutex::new(OverlayState::Stopped));
            app.manage(state_cell.clone());
            let presenter: Arc<dyn OverlayPresenter> = Arc::new(TauriOverlayPresenter::new(app.handle())?);
            app.manage(presenter.clone());
            let output_dir = PathBuf::from(settings::load().output_dir);
            let sink: Arc<dyn LogSink> = Arc::new(StoreLogSink::new(FsLogStore::new(output_dir)));
            app.manage(sink);
            let (events, inbox) = mpsc::channel();
            app.manage(events);
            let handle = app.handle().clone();
            std::thread::spawn(move || engine::run(handle, running, state_cell, presenter, inbox));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
```

### Edit 8.5: replace `RS/src/platform/mod.rs` entirely
```rust
pub mod frame;
pub mod ocr;
pub mod overlay;
pub mod permission;
pub mod store;
pub mod window;
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet
# Expected: all pass, incl. 8 new engine tests. Old state/mode/calibration/template tests no longer compile in (modules unregistered).
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): drive the overlay from read-only detection instead of clicking"
```

---

## Task 9: Removing the auto-pilot

**Files:** delete `RS/src/state.rs`, `RS/src/mode.rs`, `RS/src/calibration.rs`,
`RS/src/platform/input.rs`, `RS/src/platform/clipboard.rs`, `RS/src/platform/template.rs`;
replace `RS/src/ports.rs` and `RS/src/buttons.rs`; edit `RS/Cargo.toml`.

### Edit 9.1: delete the dead modules
```bash
cd apps/battle-log-capture/src-tauri/src
git rm -q state.rs mode.rs calibration.rs platform/input.rs platform/clipboard.rs platform/template.rs
```

### Edit 9.2: replace `RS/src/ports.rs` entirely
```rust
/// Platform side-effect ports. The pure core logic depends only on these trait
/// signatures; concrete implementations (xcap window lookup and capture, Vision
/// OCR, filesystem save, Tauri overlay windows) are wired behind these so the
/// core stays unit-testable without a live game.
use crate::overlay_geometry::{ScreenRect, TabAnchor};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WindowInfo {
    pub title: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// A captured frame: raw RGBA bytes plus dimensions.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Frame {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

pub trait WindowProvider {
    fn find_game_window(&self) -> Option<WindowInfo>;
}

pub trait FrameCapturer {
    fn capture(&self, window: &WindowInfo) -> Option<Frame>;
}

pub trait LogStore {
    /// Save the battle-log text, returning the written file path on success.
    fn save(&self, text: &str) -> Result<String, String>;
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum OverlayError {
    #[error("overlay window `{label}` is unavailable")]
    WindowUnavailable { label: &'static str },
    #[error("overlay window `{label}` failed: {reason}")]
    Window { label: &'static str, reason: String },
}

/// Shows, moves, and hides the capture tab and Continue shield windows.
pub trait OverlayPresenter: Send + Sync {
    fn show_tab(&self, game: &WindowInfo, anchor: TabAnchor) -> Result<(), OverlayError>;
    /// Resize the tab for its expanded/collapsed content at its current anchor.
    fn set_tab_expanded(&self, expanded: bool) -> Result<(), OverlayError>;
    fn hide_tab(&self) -> Result<(), OverlayError>;
    /// `local` is window-local; the presenter offsets it by the game origin.
    fn show_shield(&self, game: &WindowInfo, local: ScreenRect) -> Result<(), OverlayError>;
    fn hide_shield(&self) -> Result<(), OverlayError>;
}

/// Screen-recording authorization (macOS). On other platforms this is always
/// authorized, so the concrete implementation reports `true`.
pub trait ScreenCaptureAccess {
    /// True if the OS has granted screen-recording access.
    fn is_authorized(&self) -> bool;
    /// Request authorization, triggering the OS prompt if undetermined.
    /// Returns true if authorized after the call.
    fn request(&self) -> bool;
}

/// A recognized text region within a captured frame, in frame-local pixel
/// coordinates (top-left origin).
#[derive(Debug, Clone, PartialEq)]
pub struct TextMatch {
    pub text: String,
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

pub trait TextRecognizer {
    /// Recognize text in `frame` and return the matches whose text equals one
    /// of `needles` (case-insensitive, trimmed). Coordinates are frame-local.
    fn find_text(&self, frame: &Frame, needles: &[String]) -> Vec<TextMatch>;

    /// Like `find_text`, but a match is any recognized string that *contains*
    /// one of `needles` as a substring.
    fn find_text_containing(&self, frame: &Frame, needles: &[String]) -> Vec<TextMatch>;
}
```

### Edit 9.3: replace `RS/src/buttons.rs` entirely
```rust
/// Localized results-screen labels, extracted from PTCG Live's translation
/// cache (`localization-cache/{monthly}/{locale}`). Matching is
/// case-insensitive, so the mixed casing across locales is fine.
use crate::coords::RelativeRect;

pub struct ButtonLabels {
    pub battle_log: &'static str,
    pub continue_label: &'static str,
}

pub const BUTTON_LABELS: &[(&str, ButtonLabels)] = &[
    ("en",    ButtonLabels { battle_log: "Battle Log",           continue_label: "Continue" }),
    ("de",    ButtonLabels { battle_log: "Kampf-Protokoll",      continue_label: "Fortfahren" }),
    ("es",    ButtonLabels { battle_log: "registro del combate", continue_label: "Continuar" }),
    ("es_la", ButtonLabels { battle_log: "registro del combate", continue_label: "Continuar" }),
    ("fr",    ButtonLabels { battle_log: "Journal de combat",    continue_label: "Continuer" }),
    ("it",    ButtonLabels { battle_log: "registro lotta",       continue_label: "Continua" }),
    ("ptbr",  ButtonLabels { battle_log: "Registro de Batalha",  continue_label: "Continuar" }),
];

/// Needle set for the "Battle Log" label across all locales: the results-screen
/// tab (earliest reliable match-over signal) and the open drawer's title.
pub fn battle_log_needles() -> Vec<String> {
    BUTTON_LABELS.iter().map(|(_, l)| l.battle_log.to_string()).collect()
}

/// Needle set for the results screen's "Continue" button across all locales;
/// the Continue shield is placed over the first match.
pub fn continue_needles() -> Vec<String> {
    BUTTON_LABELS.iter().map(|(_, l)| l.continue_label.to_string()).collect()
}

/// Region of the results screen where the "Battle Log" tab label renders, as
/// fractions of the captured frame. Measured from the live client across three
/// separate matches: the tab's top-left sat at x=1220, y=1213 in the
/// 2560x1496 capture every time (only its width varied 119..127px with the
/// localized label length). This rect pads that box with margin while staying
/// ~1.5% of the frame, so recognizing it is ~4x cheaper than the full window.
pub fn battle_log_region() -> RelativeRect {
    RelativeRect { x0: 0.43, y0: 0.76, x1: 0.58, y1: 0.86 }
}

/// Region at the top of the window where the open Battle Log drawer shows its
/// own "Battle Log" title. Seeing it keeps the results screen "present" while
/// the drawer covers the results-screen tab.
pub fn drawer_title_region() -> RelativeRect {
    RelativeRect { x0: 0.0, y0: 0.0, x1: 1.0, y1: 0.25 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn battle_log_needles_cover_english_and_german() {
        let needles = battle_log_needles();
        assert!(needles.iter().any(|n| n == "Battle Log"));
        assert!(needles.iter().any(|n| n == "Kampf-Protokoll"));
    }

    #[test]
    fn continue_needles_cover_english_and_german() {
        let needles = continue_needles();
        assert!(needles.iter().any(|n| n == "Continue"));
        assert!(needles.iter().any(|n| n == "Fortfahren"));
    }

    #[test]
    fn every_locale_has_all_labels() {
        for (locale, labels) in BUTTON_LABELS {
            for (field, value) in [("battle_log", labels.battle_log), ("continue", labels.continue_label)] {
                assert!(!value.trim().is_empty(), "{locale} {field} must be non-empty");
            }
        }
    }
}
```

### Edit 9.4: drop the automation dependencies
**File:** `RS/Cargo.toml`
old_str:
```
xcap = "0.9"
arboard = "3"
enigo = "0.6"
image = "0.25"
imageproc = "0.25"
tracing = "0.1"
```
new_str:
```
xcap = "0.9"
image = "0.25"
tracing = "0.1"
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet && cargo build --quiet
grep -rn "enigo\|arboard\|imageproc\|InputController\|ClipboardReader\|TemplateMatcher" src Cargo.toml
# Expected: tests pass, build succeeds, grep prints nothing
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "refactor(capture): remove the auto-click capture path"
```

---

## Task 10: Adding overlay bindings and state labels to the UI

**Files:** `UI/src/lib/tauri.ts`, `UI/src/lib/capture-status.ts`, `UI/src/lib/capture-status.test.ts`

### Edit 10.1: command + event bindings
**File:** `UI/src/lib/tauri.ts`
old_str:
```
export interface Settings {
  output_dir: string;
  player_name: string;
}
```
new_str:
```
export interface OverlayStateEvent {
  state: string;
}

export interface Settings {
  output_dir: string;
  player_name: string;
}

export type SubmitOutcome = { kind: "alreadySaved" } | { kind: "saved"; path: string };

export const OVERLAY_STATE_EVENT = "overlay://state";
```

### Edit 10.2: overlay commands
**File:** `UI/src/lib/tauri.ts`
old_str:
```
export const getCaptureState = () => invoke<string>("get_capture_state");
```
new_str:
```
export const getCaptureState = () => invoke<string>("get_capture_state");
export const submitBattleLog = (text: string) => invoke<SubmitOutcome>("submit_battle_log", { text });
export const dismissShield = () => invoke<void>("dismiss_shield");
export const setTabExpanded = (expanded: boolean) => invoke<void>("set_tab_expanded", { expanded });
```

### Edit 10.3: new state labels (RED first: update the test)
**File:** `UI/src/lib/capture-status.test.ts` — replace entirely:
```ts
import { describe, expect, it } from "vitest";

import { labelForState } from "./capture-status";

describe("labelForState", () => {
  it("maps overlay states to friendly labels", () => {
    expect(labelForState("InMatch").label).toBe("Watching for results");
    expect(labelForState("Results").label).toContain("save your battle log");
    expect(labelForState("Saved")).toEqual({ label: "Battle log saved", tone: "positive" });
    expect(labelForState("PermissionRequired").tone).toBe("critical");
  });
  it("maps stopped and waiting states", () => {
    expect(labelForState("Stopped")).toEqual({ label: "Stopped", tone: "secondary" });
    expect(labelForState("NoWindow").label).toBe("Waiting for the game");
    expect(labelForState("Dismissed").tone).toBe("caution");
  });
  it("falls back to the raw state for unknown values", () => {
    expect(labelForState("SomethingNew").label).toBe("SomethingNew");
  });
  it("falls back for Object.prototype keys", () => {
    expect(labelForState("toString").label).toBe("toString");
    expect(labelForState("toString").tone).toBe("secondary");
  });
});
```
Run `cd apps/battle-log-capture/ui && pnpm test` → **expect FAIL** (old labels).

### Edit 10.4: the label map (GREEN)
**File:** `UI/src/lib/capture-status.ts`
old_str:
```
const MAP: Record<string, StateLabel> = {
  AwaitingNextMatch: { label: "Resting — waiting for next match", tone: "secondary" },
  Captured: { label: "Captured", tone: "positive" },
  CloseDetected: { label: "Closing drawer", tone: "info" },
  ConfirmDetected: { label: "Confirming", tone: "info" },
  ConfirmPressed: { label: "Confirmed", tone: "info" },
  ExportDetected: { label: "Exporting", tone: "info" },
  ExportPressed: { label: "Export clicked", tone: "info" },
  Idle: { label: "Idle", tone: "secondary" },
  LogTabDetected: { label: "Results screen detected", tone: "info" },
  PanelOpened: { label: "Opening battle log", tone: "info" },
  PermissionRequired: { label: "Screen recording permission needed", tone: "critical" },
  Running: { label: "Running", tone: "positive" },
  Stopped: { label: "Stopped", tone: "secondary" },
  Watching: { label: "Watching for results", tone: "info" },
};
```
new_str:
```
const MAP: Record<string, StateLabel> = {
  Dismissed: { label: "Shield skipped", tone: "caution" },
  InMatch: { label: "Watching for results", tone: "info" },
  NoWindow: { label: "Waiting for the game", tone: "secondary" },
  PermissionRequired: { label: "Screen recording permission needed", tone: "critical" },
  Results: { label: "Results screen — save your battle log", tone: "brand" },
  Saved: { label: "Battle log saved", tone: "positive" },
  Stopped: { label: "Stopped", tone: "secondary" },
};
```

### Test
```bash
cd apps/battle-log-capture/ui && pnpm test && pnpm typecheck && pnpm lint
# Expected: 4 passed; typecheck + lint clean
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture-ui): add overlay command bindings and state labels"
```

---

## Task 11: Adding the capture-tab reducer

**Files:** `UI/src/lib/capture-tab.ts` (new), `UI/src/lib/capture-tab.test.ts` (new)

### Edit 11.1 (RED): new file `UI/src/lib/capture-tab.test.ts`
```ts
import { describe, expect, it } from "vitest";

import { initialTab, isBlank, tabReducer } from "./capture-tab";

const expanded = tabReducer(initialTab, { type: "expand" });

describe("tabReducer", () => {
  it("expands and edits", () => {
    expect(expanded.phase).toBe("expanded");
    expect(tabReducer(expanded, { text: "Setup", type: "edit" }).text).toBe("Setup");
  });
  it("refuses to submit blank text", () => {
    const next = tabReducer(expanded, { type: "submit" });
    expect(next.phase).toBe("expanded");
    expect(next.error).toBe("Paste your battle log first.");
  });
  it("submits non-blank text", () => {
    const filled = tabReducer(expanded, { text: "Setup", type: "edit" });
    expect(tabReducer(filled, { type: "submit" })).toEqual({ error: null, phase: "submitting", text: "Setup" });
  });
  it("shows a failure inline and keeps the text", () => {
    const submitting = tabReducer(tabReducer(expanded, { text: "x", type: "edit" }), { type: "submit" });
    expect(tabReducer(submitting, { message: "nope", type: "failed" })).toEqual({ error: "nope", phase: "expanded", text: "x" });
  });
  it("resets after a save", () => {
    const submitting = tabReducer(tabReducer(expanded, { text: "x", type: "edit" }), { type: "submit" });
    expect(tabReducer(submitting, { type: "saved" })).toEqual(initialTab);
  });
  it("cannot collapse mid-submit", () => {
    const submitting = tabReducer(tabReducer(expanded, { text: "x", type: "edit" }), { type: "submit" });
    expect(tabReducer(submitting, { type: "collapse" }).phase).toBe("submitting");
    expect(tabReducer(expanded, { type: "collapse" }).phase).toBe("collapsed");
  });
  it("editing clears the error", () => {
    const errored = tabReducer(expanded, { type: "submit" });
    expect(tabReducer(errored, { text: "a", type: "edit" }).error).toBeNull();
  });
});

describe("isBlank", () => {
  it("treats whitespace as blank", () => {
    expect(isBlank("  \n")).toBe(true);
    expect(isBlank("Setup")).toBe(false);
  });
});
```
Run `pnpm test` → **expect FAIL** (module missing).

### Edit 11.2 (GREEN): new file `UI/src/lib/capture-tab.ts`
```ts
export type TabAction =
  | { message: string; type: "failed" }
  | { text: string; type: "edit" }
  | { type: "collapse" }
  | { type: "expand" }
  | { type: "saved" }
  | { type: "submit" };

export interface TabModel {
  error: null | string;
  phase: TabPhase;
  text: string;
}

export type TabPhase = "collapsed" | "expanded" | "submitting";

export const initialTab: TabModel = { error: null, phase: "collapsed", text: "" };

export function isBlank(text: string): boolean {
  return text.trim() === "";
}

export function tabReducer(model: TabModel, action: TabAction): TabModel {
  switch (action.type) {
    case "collapse":
      return model.phase === "submitting" ? model : { ...model, error: null, phase: "collapsed" };
    case "edit":
      return { ...model, error: null, text: action.text };
    case "expand":
      return { ...model, phase: "expanded" };
    case "failed":
      return { ...model, error: action.message, phase: "expanded" };
    case "saved":
      return initialTab;
    case "submit":
      return isBlank(model.text)
        ? { ...model, error: "Paste your battle log first." }
        : { ...model, error: null, phase: "submitting" };
  }
}
```

### Test
```bash
cd apps/battle-log-capture/ui && pnpm test && pnpm typecheck && pnpm lint
# Expected: 12 passed; clean
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture-ui): add the capture-tab interaction reducer"
```

---

## Task 12: Building the capture tab

**Files:** `UI/src/overlay/CaptureTab.tsx` (new)

### Edit 12.1: new file `UI/src/overlay/CaptureTab.tsx`
```tsx
import { Button, Callout, Field, Textarea } from "@pokedojo/ui";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { initialTab, isBlank, tabReducer } from "../lib/capture-tab";
import {
  getCaptureState,
  OVERLAY_STATE_EVENT,
  type OverlayStateEvent,
  setTabExpanded,
  submitBattleLog,
} from "../lib/tauri";

const TEXTAREA_ID = "battle-log";

export function CaptureTab() {
  const [model, dispatch] = useReducer(tabReducer, initialTab);
  const [overlayState, setOverlayState] = useState<null | string>(null);
  const [bridgeError, setBridgeError] = useState<null | string>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const expanded = model.phase !== "collapsed";

  useEffect(() => {
    getCaptureState()
      .then(setOverlayState)
      .catch((err: unknown) => setBridgeError(String(err)));
    const unlisten = listen<OverlayStateEvent>(OVERLAY_STATE_EVENT, (event) => setOverlayState(event.payload.state));
    unlisten.catch((err: unknown) => setBridgeError(String(err)));
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    setTabExpanded(expanded).catch((err: unknown) => setBridgeError(String(err)));
    if (expanded) textareaRef.current?.focus();
  }, [expanded]);

  // Close only collapses the tab; the shield has its own Skip.
  const close = useCallback(() => dispatch({ type: "collapse" }), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const submit = () => {
    dispatch({ type: "submit" });
    if (isBlank(model.text)) return;
    submitBattleLog(model.text)
      .then(() => dispatch({ type: "saved" }))
      .catch((err: unknown) => dispatch({ message: String(err), type: "failed" }));
  };

  if (!expanded) {
    const tucked = overlayState === "Saved";
    return (
      <div className="flex h-screen w-screen">
        <Button
          aria-label="Save battle log"
          className="h-full w-full rounded-b-none"
          onClick={() => dispatch({ type: "expand" })}
          size="sm"
          variant={tucked ? "positive" : "brand"}
        >
          {tucked ? null : "Save battle log"}
        </Button>
      </div>
    );
  }

  return (
    <form
      className="flex h-screen w-screen flex-col gap-2 rounded-t-lg border border-border bg-surface-raised p-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-content-primary">Save battle log</h2>
        <Button onClick={close} size="sm" type="button" variant="ghost">
          Close
        </Button>
      </div>
      <Field
        className="min-h-0 flex-1"
        description="In the game: Battle Log → Export, then paste here (⌘V)."
        error={model.error}
        htmlFor={TEXTAREA_ID}
        label="Battle log"
      >
        <Textarea
          className="min-h-0 flex-1 font-mono text-xs"
          disabled={model.phase === "submitting"}
          id={TEXTAREA_ID}
          onChange={(event) => dispatch({ text: event.target.value, type: "edit" })}
          placeholder="Paste the exported battle log"
          ref={textareaRef}
          value={model.text}
        />
      </Field>
      {bridgeError !== null ? <Callout variant="critical">{bridgeError}</Callout> : null}
      <Button isLoading={model.phase === "submitting"} size="sm" type="submit">
        Save
      </Button>
    </form>
  );
}
```

### Test
```bash
cd apps/battle-log-capture/ui && pnpm test && pnpm typecheck && pnpm lint
# Expected: 12 passed; clean
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture-ui): add the capture tab overlay"
```

---

## Task 13: Building the Continue shield and routing windows

**Files:** `UI/src/overlay/ContinueShield.tsx` (new), `UI/src/main.tsx` (replace)

### Edit 13.1: new file `UI/src/overlay/ContinueShield.tsx`
```tsx
import { Button, Callout } from "@pokedojo/ui";
import { useState } from "react";

import { dismissShield } from "../lib/tauri";

export function ContinueShield() {
  const [error, setError] = useState<null | string>(null);
  const [skipping, setSkipping] = useState(false);

  const skip = () => {
    setSkipping(true);
    dismissShield()
      .catch((err: unknown) => setError(String(err)))
      .finally(() => setSkipping(false));
  };

  return (
    <div className="flex h-screen w-screen items-center justify-between gap-2 rounded-md border border-border bg-surface-raised px-3">
      {error !== null ? (
        <Callout variant="critical">{error}</Callout>
      ) : (
        <p className="text-xs font-semibold text-content-primary">Save your battle log first</p>
      )}
      <Button isLoading={skipping} onClick={skip} size="sm" variant="ghost">
        Skip
      </Button>
    </div>
  );
}
```

### Edit 13.2: replace `UI/src/main.tsx` entirely
```tsx
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@pokedojo/ui/src/globals.css";

import { App } from "./App";
import { CaptureTab } from "./overlay/CaptureTab";
import { ContinueShield } from "./overlay/ContinueShield";

function rootFor(label: string): ReactNode {
  switch (label) {
    case "capture-tab":
      return <CaptureTab />;
    case "continue-shield":
      return <ContinueShield />;
    default:
      return <App />;
  }
}

const label = getCurrentWebviewWindow().label;
if (label !== "main") {
  // Overlay windows are transparent; only their content should paint.
  document.documentElement.classList.add("bg-transparent");
  document.body.classList.add("bg-transparent");
}

const rootEl = document.getElementById("root");
if (rootEl === null) {
  // eslint-disable-next-line no-restricted-syntax -- Tauri bootstrap fails fast if the mount node is absent
  throw new Error("#root element not found");
}

createRoot(rootEl).render(<StrictMode>{rootFor(label)}</StrictMode>);
```

### Test
```bash
cd apps/battle-log-capture/ui && pnpm test && pnpm typecheck && pnpm lint && pnpm build
cd ../src-tauri && cargo build --quiet
# Expected: all clean
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture-ui): add the Continue shield and route overlay windows"
```

---

## Task 14: Updating the research doc

**Files:** `docs/research/ptcgl-battle-data-capture.md`

### Edit 14.1: TL;DR
old_str:
```
  players. Hardening upgrades: a **passive pasteboard listener** (no OCR, no clicks) and
  **parser templates regenerated from the 227 `blog_loc_*` keys in the localization cache**.
```
new_str:
```
  players. It now ships as a player-driven overlay — a paste tab plus a Continue shield, with
  no game automation (ADR 0013) — alongside **parser templates regenerated from the 227
  `blog_loc_*` keys in the localization cache**.
```

### Edit 14.2: conclusions §4 item 2
old_str:
```
2. **Hardening path A — passive pasteboard listener.** The current engine
   (`apps/battle-log-capture/src-tauri/src/engine.rs`) OCR-scans for the Battle Log tab, clicks
   Export, then polls the clipboard in a timing-sensitive state machine. A global
   `NSPasteboard` change-count listener catches the log the instant the user presses Export —
   no OCR, no clicks, no accessibility grants beyond pasteboard access, and trivial to reason
   about. Keep the OCR path as an optional auto-pilot.
```
new_str:
```
2. **Player-driven capture overlay (supersedes the pasteboard-listener idea).** The app no
   longer clicks anything in the game (ToS §3(iii)). A capture tab anchored to the game window
   takes a pasted log, and a Continue shield — raised by read-only OCR of the results screen —
   covers Continue until the log is saved or skipped. See
   `docs/specs/battle-log-capture-overlay.md` and
   `docs/adr/0013-battle-log-capture-overlay-no-automation.md`.
```

### Commit
```bash
git add docs/research/ptcgl-battle-data-capture.md && git commit -m "docs(capture): point the research conclusions at the overlay design"
```

---

## Review fixes (after Tasks 1–14)

Independent review verdict applied (TDD where testable):
- `fix(capture): throttle Continue OCR and surface overlay window errors` — `CONTINUE_LOOKUP_EVERY = 4`; `EngineCtx::overlay_error` + `publish_error` (tests: `continue_lookup_is_throttled_until_found`, `overlay_errors_are_recorded_then_cleared`).
- `fix(capture): keep the shield up when a stale log is re-pasted` — `commands::shield_event` (Saved only) + UI `actionForOutcome` (tests in `commands.rs`, `capture-tab.test.ts`).
- `fix(capture): show overlays without stealing focus and exit when the main window closes` — `orderFrontRegardless`, non-focusable shield, `on_window_event` exit. **Verify in Task 15.**

Review round 2 (lenses: ticket-trace, break-it, skill-authoring + fix-commit review; 0 critical):
- `fix(capture): keep the expanded results tab clear of the Battle Log tab` — expanded Center/CenterTucked tab sits above `battle_log_region` (tests in `overlay_geometry.rs`).
- `fix(capture): report overlay AppKit failures so the engine retries and surfaces them` — single blocking `raise()` (level + Spaces + `orderFrontRegardless`).
- `fix(capture-ui): show status details such as overlay error reasons` — `historyText`.
- `fix(capture-ui): refresh logs after a tab save and judge outcomes against current state` — `logSavedState`, `overlayStateRef`, new empty-state copy.
- `docs(capture): trim glossary entries and align the spec with the reviewed code`.

## Task 15: Verifying manually against the live game

Run `cd apps/battle-log-capture && pnpm --filter ./ui build && cd src-tauri && cargo tauri dev`
(or `cargo run`) with PTCG Live open. Record each result in the PR.

1. **Anchors.** During a match the tab sits in the bottom-right corner over empty space.
   Screenshot the results screen: the center tab sits below the Battle Log tab, and the shield
   fully covers Continue. If not, adjust `TAB_INSET_PT` / `TAB_*_PT` / `SHIELD_PAD_PT` /
   `SHIELD_MIN_PT` in `RS/src/overlay_geometry.rs`, update the affected expected values in its
   tests, re-run `cargo test`, and commit `fix(capture): calibrate overlay anchors`.
2. **Flow.** Finish a match → shield + center tab appear. Open Battle Log → shield stays.
   Export, expand tab, ⌘V, Save → spinner, tab tucks, shield drops. Continue → tab returns to
   the corner. The saved file appears in the main window's logs browser.
3. **Errors.** Paste junk → inline "doesn't look like a battle log". Paste the same log twice →
   success, one file. Close/Esc collapses the tab without dropping the shield. Skip drops it.
4. **Window.** Move the game window mid-match and on results → overlays follow. Minimize /
   quit the game → overlays hide. Fullscreen game → overlays float above it. Second monitor →
   overlays follow.
5. **Permissions.** Only Screen Recording is requested; no Accessibility prompt.
6. **Focus.** When the shield/tab appear or move, the game keeps keyboard focus. Clicking the
   tab focuses its textarea (⌘V works); clicking Skip on the non-focusable shield still works.
7. **Stale paste.** With the previous match's log still on the clipboard, paste on a new results
   screen → "already saved" message; shield stays up.
8. **Quit.** Closing the main window quits the app (overlays disappear).
9. **Expanded tab.** On the results screen, expanding the tab leaves the Battle Log tab and Continue shield visible and clickable.

---

# Revision 2 — capture drawer, focus gating, detection latency

Spec: `docs/specs/battle-log-capture-overlay.md` (Revision 2). Live test findings (2026-10-06): the
tab floated over other apps; detection felt slow. Measured per poll (2560×1496): release find
~25ms / capture ~40ms / region OCR ~40ms / full-frame OCR ~250ms; debug capture ~170ms, full-frame
OCR ~2.1s. Continue measured at x 0.470–0.531, y 0.939–0.961.

| # | Task | Status |
|---|---|---|
| 16 | Adding focus tracking | ⬜ |
| 17 | Adding the game pid to WindowInfo | ⬜ |
| 18 | Enumerating windows once per poll | ⬜ |
| 19 | Cropping the Continue lookup | ⬜ |
| 20 | Adding drawer geometry | ⬜ |
| 21 | Reading the active app on macOS | ⬜ |
| 22 | Replacing the tab with the drawer in a faster, focus-gated engine | ⬜ |
| 23 | Making the main window optional | ⬜ |
| 24 | Adding the paste and drawer reducers | ⬜ |
| 25 | Adding the paste box to App | ⬜ |
| 26 | Building the slide-out drawer | ⬜ |

## Task 16: Adding focus tracking ✅

**Files:** `RS/src/focus.rs` (new), `RS/src/lib.rs`

### Edit 16.1: register the module
**File:** `RS/src/lib.rs`
old_str:
```
pub mod events;
pub mod gate;
```
new_str:
```
pub mod events;
pub mod focus;
pub mod gate;
```

### Edit 16.2: new file `RS/src/focus.rs`
```rust
//! Whether the overlays may show: only over the active game. Pure.

/// The process id of the active (frontmost) application.
pub trait FocusProbe {
    fn active_pid(&self) -> Option<u32>;
}

/// Remembers the last active app that wasn't us, so clicking into our own
/// overlay (to paste) keeps it visible when the player came from the game.
#[derive(Debug, Default)]
pub struct FocusTracker {
    last_external: Option<u32>,
}

impl FocusTracker {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn observe(&mut self, active: Option<u32>, game_pid: u32, own_pid: u32) -> bool {
        match active {
            Some(pid) if pid == own_pid => self.last_external == Some(game_pid),
            other => {
                self.last_external = other;
                other == Some(game_pid)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GAME: u32 = 4242;
    const US: u32 = 7;
    const OTHER: u32 = 999;

    #[test]
    fn visible_while_the_game_is_active() {
        assert!(FocusTracker::new().observe(Some(GAME), GAME, US));
    }

    #[test]
    fn stays_visible_when_we_become_active_from_the_game() {
        let mut f = FocusTracker::new();
        f.observe(Some(GAME), GAME, US);
        assert!(f.observe(Some(US), GAME, US));
    }

    #[test]
    fn hidden_when_we_become_active_from_another_app() {
        let mut f = FocusTracker::new();
        f.observe(Some(OTHER), GAME, US);
        assert!(!f.observe(Some(US), GAME, US));
    }

    #[test]
    fn hidden_while_another_app_is_active() {
        let mut f = FocusTracker::new();
        f.observe(Some(GAME), GAME, US);
        assert!(!f.observe(Some(OTHER), GAME, US));
        assert!(!f.observe(Some(US), GAME, US));
    }

    #[test]
    fn hidden_when_the_active_app_is_unknown() {
        let mut f = FocusTracker::new();
        f.observe(Some(GAME), GAME, US);
        assert!(!f.observe(None, GAME, US));
        assert!(!f.observe(Some(US), GAME, US));
    }
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet focus
# Expected: 5 passed
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): add focus tracking so overlays show only over the active game"
```

---

## Task 17: Adding the game pid to WindowInfo ✅

**Files:** `RS/src/ports.rs`, `RS/src/platform/window.rs`, `RS/src/overlay_geometry.rs`, `RS/src/engine.rs`

### Edit 17.1: field
**File:** `RS/src/ports.rs`
old_str:
```
pub struct WindowInfo {
    pub title: String,
```
new_str:
```
pub struct WindowInfo {
    pub title: String,
    /// The owning process, used to tell whether the game is the active app.
    pub pid: u32,
```

### Edit 17.2: provider fills it
**File:** `RS/src/platform/window.rs`
old_str:
```
            return Some(WindowInfo {
                title,
```
new_str:
```
            return Some(WindowInfo {
                title,
                pid: window.pid().unwrap_or(0),
```

### Edit 17.3: geometry test window
**File:** `RS/src/overlay_geometry.rs`
old_str:
```
        WindowInfo { title: "Pokemon TCG Live".into(), x: 100, y: 50, width: 1280, height: 748 }
```
new_str:
```
        WindowInfo { title: "Pokemon TCG Live".into(), pid: 4242, x: 100, y: 50, width: 1280, height: 748 }
```

### Edit 17.4: geometry short-window test
**File:** `RS/src/overlay_geometry.rs`
old_str:
```
        let g = WindowInfo { title: "x".into(), x: 0, y: 40, width: 800, height: 300 };
```
new_str:
```
        let g = WindowInfo { title: "x".into(), pid: 4242, x: 0, y: 40, width: 800, height: 300 };
```

### Edit 17.5: engine test window
**File:** `RS/src/engine.rs`
old_str:
```
        WindowInfo { title: "Pokemon TCG Live".into(), x: 0, y: 0, width: 1280, height: 748 }
```
new_str:
```
        WindowInfo { title: "Pokemon TCG Live".into(), pid: 4242, x: 0, y: 0, width: 1280, height: 748 }
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet && cargo build --quiet --examples
# Expected: all pass (compile-only change)
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): record the game window's process id"
```

---

## Task 18: Enumerating windows once per poll ✅

**Files:** `RS/src/platform/window.rs` (replace)

`XcapWindowProvider` stays (the `bench_region` example uses it); the engine switches to
`XcapGame` in Task 22.

### Edit 18.1: replace `RS/src/platform/window.rs` entirely
```rust
use std::cell::RefCell;

use crate::ports::{Frame, FrameCapturer, WindowInfo, WindowProvider};

/// Finds the PTCG Live window by title, using `xcap`.
pub struct XcapWindowProvider {
    title_hint: String,
}

impl XcapWindowProvider {
    pub fn new(title_hint: impl Into<String>) -> Self {
        Self { title_hint: title_hint.into() }
    }
}

impl WindowProvider for XcapWindowProvider {
    fn find_game_window(&self) -> Option<WindowInfo> {
        find(&self.title_hint).map(|(_, info)| info)
    }
}

/// Finds the game window and captures it from the same handle, so each poll
/// enumerates windows once. Single-threaded (engine loop only).
pub struct XcapGame {
    title_hint: String,
    found: RefCell<Option<xcap::Window>>,
}

impl XcapGame {
    pub fn new(title_hint: impl Into<String>) -> Self {
        Self { title_hint: title_hint.into(), found: RefCell::new(None) }
    }
}

impl WindowProvider for XcapGame {
    fn find_game_window(&self) -> Option<WindowInfo> {
        let hit = find(&self.title_hint);
        let info = hit.as_ref().map(|(_, info)| info.clone());
        *self.found.borrow_mut() = hit.map(|(window, _)| window);
        info
    }
}

impl FrameCapturer for XcapGame {
    fn capture(&self, _window: &WindowInfo) -> Option<Frame> {
        let found = self.found.borrow();
        let img = found.as_ref()?.capture_image().ok()?;
        Some(Frame { width: img.width(), height: img.height(), rgba: img.into_raw() })
    }
}

fn find(title_hint: &str) -> Option<(xcap::Window, WindowInfo)> {
    let windows = xcap::Window::all().ok()?;
    for window in windows {
        let title = window.title().unwrap_or_default();
        if !crate::title::matches_title(&title, title_hint) {
            continue;
        }
        if window.is_minimized().unwrap_or(false) {
            continue;
        }
        let info = WindowInfo {
            title,
            pid: window.pid().unwrap_or(0),
            x: window.x().unwrap_or(0),
            y: window.y().unwrap_or(0),
            width: window.width().unwrap_or(0),
            height: window.height().unwrap_or(0),
        };
        return Some((window, info));
    }
    None
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet && cargo build --quiet --examples
# Expected: all pass (platform glue; verified live in Task 15)
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "perf(capture): find and capture the game window from one enumeration"
```

---

## Task 19: Cropping the Continue lookup ✅

**Files:** `RS/src/buttons.rs`, `RS/src/detection.rs`

### Edit 19.1: the measured region
**File:** `RS/src/buttons.rs`
old_str:
```
/// Region at the top of the window where the open Battle Log drawer shows its
```
new_str:
```
/// Region of the results screen where the Continue button label renders, as
/// fractions of the captured frame. Measured live: "CONTINUE" at x 0.470–0.531,
/// y 0.939–0.961 of a 2560x1496 capture; padded so localized labels still fit.
pub fn continue_region() -> RelativeRect {
    RelativeRect { x0: 0.40, y0: 0.90, x1: 0.60, y1: 1.0 }
}

/// Region at the top of the window where the open Battle Log drawer shows its
```

### Edit 19.2: crop import
**File:** `RS/src/detection.rs`
old_str:
```
use crate::buttons::{battle_log_needles, battle_log_region, continue_needles, drawer_title_region};
```
new_str:
```
use crate::buttons::{battle_log_needles, battle_log_region, continue_needles, continue_region, drawer_title_region};
```

### Edit 19.3 (RED): test the crop + mapping
**File:** `RS/src/detection.rs`
old_str:
```
    #[test]
    fn find_continue_returns_the_first_match() {
        let probe = OcrResultsProbe::new(FixedOcr(vec![label("Continue", 130), label("Continue", 10)]));
        assert_eq!(probe.find_continue(&frame()).map(|m| m.y), Some(130));
    }
```
new_str:
```
    #[test]
    fn find_continue_maps_the_cropped_match_back_to_the_frame() {
        // 256x150 frame: continue_region starts at (round(0.40*256), round(0.90*150)) = (102, 135).
        let probe = OcrResultsProbe::new(FixedOcr(vec![label("Continue", 3), label("Continue", 9)]));
        let m = probe.find_continue(&frame()).unwrap();
        assert_eq!((m.x, m.y), (100 + 102, 3 + 135));
    }

    #[test]
    fn find_continue_is_none_without_a_match() {
        assert!(OcrResultsProbe::new(FixedOcr(Vec::new())).find_continue(&frame()).is_none());
    }
```

Run `cargo test --quiet detection` → **expect FAIL** (`find_continue_maps…`: full-frame coordinates are returned unmapped).

### Edit 19.4 (GREEN): crop to the region
**File:** `RS/src/detection.rs`
old_str:
```
    fn find_continue(&self, frame: &Frame) -> Option<TextMatch> {
        self.ocr.find_text(frame, &continue_needles()).into_iter().next()
    }
```
new_str:
```
    fn find_continue(&self, frame: &Frame) -> Option<TextMatch> {
        let crop = crop_frame(frame, continue_region())?;
        let m = self.ocr.find_text(&crop.frame, &continue_needles()).into_iter().next()?;
        Some(TextMatch { x: m.x + crop.origin_x, y: m.y + crop.origin_y, ..m })
    }
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet detection
# Expected: all detection tests pass
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "perf(capture): OCR only the measured Continue region"
```

---

## Task 20: Adding drawer geometry ✅

**Files:** `RS/src/overlay_geometry.rs`

### Edit 20.1 (RED): tests
**File:** `RS/src/overlay_geometry.rs`
old_str:
```
    #[test]
    fn shield_divides_retina_scale_and_enforces_minimum() {
```
new_str:
```
    #[test]
    fn closed_drawer_is_a_handle_at_the_bottom_left() {
        assert_eq!(drawer_rect(&game(), false), ScreenRect { x: 112.0, y: 754.0, width: 140.0, height: 32.0 });
    }

    #[test]
    fn open_drawer_is_full_height_on_the_left_edge() {
        assert_eq!(drawer_rect(&game(), true), ScreenRect { x: 100.0, y: 50.0, width: 380.0, height: 748.0 });
    }

    #[test]
    fn open_drawer_width_is_capped_by_the_window() {
        let g = WindowInfo { title: "x".into(), pid: 1, x: 0, y: 0, width: 800, height: 500 };
        assert_eq!(drawer_rect(&g, true).width, 320.0);
    }

    #[test]
    fn shield_divides_retina_scale_and_enforces_minimum() {
```

### Edit 20.1b: stub so the tests compile and fail
**File:** `RS/src/overlay_geometry.rs`
old_str:
```
/// Window-local shield rect for an OCR'd Continue label: padded, at least
```
new_str:
```
pub fn drawer_rect(_game: &WindowInfo, _open: bool) -> ScreenRect {
    todo!()
}

/// Window-local shield rect for an OCR'd Continue label: padded, at least
```
Run `cargo test --quiet overlay_geometry` → **expect FAIL** (3 panics).

### Edit 20.2 (GREEN): implementation
**File:** `RS/src/overlay_geometry.rs`
old_str:
```
pub fn drawer_rect(_game: &WindowInfo, _open: bool) -> ScreenRect {
    todo!()
}
```
new_str:
```
pub const HANDLE_PT: (f64, f64) = (140.0, 32.0);
pub const DRAWER_MAX_WIDTH_PT: f64 = 380.0;
pub const DRAWER_MAX_WIDTH_FRAC: f64 = 0.4;

/// Screen rect for the capture drawer window: the handle at the game's
/// bottom-left when closed, a full-height left-edge drawer when open.
pub fn drawer_rect(game: &WindowInfo, open: bool) -> ScreenRect {
    let (gx, gy) = (f64::from(game.x), f64::from(game.y));
    let (gw, gh) = (f64::from(game.width), f64::from(game.height));
    if open {
        let width = DRAWER_MAX_WIDTH_PT.min(gw * DRAWER_MAX_WIDTH_FRAC);
        return ScreenRect { x: gx, y: gy, width, height: gh };
    }
    let (width, height) = HANDLE_PT;
    ScreenRect { x: gx + TAB_INSET_PT, y: gy + gh - TAB_INSET_PT - height, width, height }
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet overlay_geometry
# Expected: all pass
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): add bottom-left drawer geometry"
```

---

## Task 21: Reading the active app on macOS ✅

**Files:** `RS/src/platform/focus.rs` (new), `RS/src/platform/mod.rs`, `RS/Cargo.toml`

Platform glue: compile-checked here, verified live.

### Edit 21.1: AppKit feature
**File:** `RS/Cargo.toml`
old_str:
```
objc2-app-kit = { version = "0.3.2", default-features = false, features = ["std", "NSResponder", "NSWindow"] }
```
new_str:
```
objc2-app-kit = { version = "0.3.2", default-features = false, features = ["std", "NSResponder", "NSWindow", "NSWorkspace"] }
```

### Edit 21.2: register the module
**File:** `RS/src/platform/mod.rs`
old_str:
```
pub mod frame;
pub mod ocr;
```
new_str:
```
pub mod focus;
pub mod frame;
pub mod ocr;
```

### Edit 21.3: new file `RS/src/platform/focus.rs`
```rust
//! The active application's process id, via AppKit.

use crate::focus::FocusProbe;

pub struct WorkspaceFocusProbe;

#[cfg(target_os = "macos")]
impl FocusProbe for WorkspaceFocusProbe {
    fn active_pid(&self) -> Option<u32> {
        use objc2_app_kit::NSWorkspace;
        use objc2_foundation::{NSNumber, NSString};

        let pid_key = NSString::from_str("NSApplicationProcessIdentifier");
        // `frontmostApplication` goes stale off the main run loop (this runs on the
        // engine thread); the deprecated `activeApplication` is real-time.
        #[allow(deprecated)]
        let active = NSWorkspace::sharedWorkspace().activeApplication();
        active
            .and_then(|dict| dict.valueForKey(&pid_key))
            .and_then(|pid| pid.downcast::<NSNumber>().ok())
            .map(|pid| pid.intValue() as u32)
    }
}

#[cfg(not(target_os = "macos"))]
impl FocusProbe for WorkspaceFocusProbe {
    fn active_pid(&self) -> Option<u32> {
        None
    }
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet
# Expected: all pass (compile check)
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): read the active app's process id from AppKit"
```

---

## Task 22: Replacing the tab with the drawer in a faster, focus-gated engine ✅

**Files:** `RS/src/overlay_geometry.rs` (replace), `RS/src/engine.rs` (replace), `RS/src/overlay_state.rs`,
`RS/src/ports.rs`, `RS/src/platform/overlay.rs`, `RS/src/commands.rs`, `RS/src/lib.rs`,
`RS/capabilities/default.json`, `UI/src/lib/tauri.ts`, `UI/src/overlay/CaptureTab.tsx`, `UI/src/main.tsx`

RED: apply with `--stub` (engine/geometry bodies become `todo!()`), confirm the new engine tests
fail, then apply for real.

### Edit 22.1: replace `RS/src/overlay_geometry.rs` entirely
```rust
//! Pure overlay geometry: where the capture drawer and Continue shield sit for
//! a given game window. All values are in points (window geometry units), never
//! captured-frame pixels.

use crate::coords::frame_to_point_scale;
use crate::ports::{Frame, TextMatch, WindowInfo};

/// A rectangle in points, top-left origin. Screen-global or window-local
/// depending on the function that produced it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScreenRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

pub const INSET_PT: f64 = 12.0;
pub const HANDLE_PT: (f64, f64) = (140.0, 32.0);
pub const DRAWER_MAX_WIDTH_PT: f64 = 380.0;
pub const DRAWER_MAX_WIDTH_FRAC: f64 = 0.4;
pub const SHIELD_PAD_PT: (f64, f64) = (16.0, 10.0);
/// Big enough for the shield's message and Skip button, whatever the label width.
pub const SHIELD_MIN_PT: (f64, f64) = (240.0, 44.0);

/// Screen rect for the capture drawer window: the handle at the game's
/// bottom-left when closed, a full-height left-edge drawer when open.
pub fn drawer_rect(game: &WindowInfo, open: bool) -> ScreenRect {
    let (gx, gy) = (f64::from(game.x), f64::from(game.y));
    let (gw, gh) = (f64::from(game.width), f64::from(game.height));
    if open {
        let width = DRAWER_MAX_WIDTH_PT.min(gw * DRAWER_MAX_WIDTH_FRAC);
        return ScreenRect { x: gx, y: gy, width, height: gh };
    }
    let (width, height) = HANDLE_PT;
    ScreenRect { x: gx + INSET_PT, y: gy + gh - INSET_PT - height, width, height }
}

/// Window-local shield rect for an OCR'd Continue label: padded, at least
/// `SHIELD_MIN_PT`, centered on the label.
pub fn shield_rect(game: &WindowInfo, frame: &Frame, m: &TextMatch) -> ScreenRect {
    let scale = f64::from(frame_to_point_scale(frame.width, game.width));
    let (lx, ly) = (f64::from(m.x) / scale, f64::from(m.y) / scale);
    let (lw, lh) = (f64::from(m.width) / scale, f64::from(m.height) / scale);
    let width = (lw + 2.0 * SHIELD_PAD_PT.0).max(SHIELD_MIN_PT.0);
    let height = (lh + 2.0 * SHIELD_PAD_PT.1).max(SHIELD_MIN_PT.1);
    ScreenRect {
        x: lx + lw / 2.0 - width / 2.0,
        y: ly + lh / 2.0 - height / 2.0,
        width,
        height,
    }
}

/// Offset a window-local rect by the game window origin.
pub fn to_screen(game: &WindowInfo, local: ScreenRect) -> ScreenRect {
    ScreenRect { x: local.x + f64::from(game.x), y: local.y + f64::from(game.y), ..local }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game() -> WindowInfo {
        WindowInfo { title: "Pokemon TCG Live".into(), pid: 4242, x: 100, y: 50, width: 1280, height: 748 }
    }

    #[test]
    fn closed_drawer_is_a_handle_at_the_bottom_left() {
        assert_eq!(drawer_rect(&game(), false), ScreenRect { x: 112.0, y: 754.0, width: 140.0, height: 32.0 });
    }

    #[test]
    fn open_drawer_is_full_height_on_the_left_edge() {
        assert_eq!(drawer_rect(&game(), true), ScreenRect { x: 100.0, y: 50.0, width: 380.0, height: 748.0 });
    }

    #[test]
    fn open_drawer_width_is_capped_by_the_window() {
        let g = WindowInfo { title: "x".into(), pid: 1, x: 0, y: 0, width: 800, height: 500 };
        assert_eq!(drawer_rect(&g, true).width, 320.0);
    }

    #[test]
    fn shield_divides_retina_scale_and_enforces_minimum() {
        let frame = Frame { width: 2560, height: 1496, rgba: Vec::new() };
        let m = TextMatch { text: "Continue".into(), x: 2000, y: 1300, width: 200, height: 40 };
        assert_eq!(shield_rect(&game(), &frame, &m), ScreenRect { x: 930.0, y: 638.0, width: 240.0, height: 44.0 });
    }

    #[test]
    fn shield_is_identical_at_1x() {
        let frame = Frame { width: 1280, height: 748, rgba: Vec::new() };
        let m = TextMatch { text: "Continue".into(), x: 1000, y: 650, width: 100, height: 20 };
        assert_eq!(shield_rect(&game(), &frame, &m), ScreenRect { x: 930.0, y: 638.0, width: 240.0, height: 44.0 });
    }

    #[test]
    fn shield_pads_a_wide_label_beyond_the_minimum() {
        let frame = Frame { width: 1280, height: 748, rgba: Vec::new() };
        let m = TextMatch { text: "Fortfahren".into(), x: 1000, y: 650, width: 300, height: 30 };
        assert_eq!(shield_rect(&game(), &frame, &m), ScreenRect { x: 984.0, y: 640.0, width: 332.0, height: 50.0 });
    }

    #[test]
    fn to_screen_adds_the_window_origin() {
        let local = ScreenRect { x: 10.0, y: 20.0, width: 30.0, height: 40.0 };
        assert_eq!(to_screen(&game(), local), ScreenRect { x: 110.0, y: 70.0, width: 30.0, height: 40.0 });
    }
}
```

### Edit 22.2: state imports
**File:** `RS/src/overlay_state.rs`
old_str:
```
use crate::overlay_geometry::{ScreenRect, TabAnchor};
```
new_str:
```
use crate::overlay_geometry::ScreenRect;
```

### Edit 22.3: drawer visibility
**File:** `RS/src/overlay_state.rs`
old_str:
```
    /// Where the capture tab goes, or `None` when it is hidden.
    pub fn tab_anchor(&self) -> Option<TabAnchor> {
        match self {
            OverlayState::InMatch => Some(TabAnchor::Corner),
            OverlayState::Results { shield: ShieldStatus::Saved, .. } => Some(TabAnchor::CenterTucked),
            OverlayState::Results { .. } => Some(TabAnchor::Center),
            _ => None,
        }
    }
```
new_str:
```
    /// Whether the capture drawer (handle or open drawer) shows over the game.
    pub fn drawer_visible(&self) -> bool {
        matches!(self, OverlayState::InMatch | OverlayState::Results { .. })
    }
```

### Edit 22.4: state test
**File:** `RS/src/overlay_state.rs`
old_str:
```
    #[test]
    fn anchors_and_shield_follow_the_state() {
        assert_eq!(S::NoWindow.tab_anchor(), None);
        assert_eq!(S::InMatch.tab_anchor(), Some(TabAnchor::Corner));
        assert_eq!(UP.tab_anchor(), Some(TabAnchor::Center));
        assert_eq!(UP.shield_rect(), None);
        assert_eq!(UP_LOCATED.shield_rect(), Some(RECT));
        let saved = transition(UP_LOCATED, E::LogSaved);
        assert_eq!(saved.tab_anchor(), Some(TabAnchor::CenterTucked));
        assert_eq!(saved.shield_rect(), None);
        assert_eq!(transition(UP_LOCATED, E::Dismissed).shield_rect(), None);
    }
```
new_str:
```
    #[test]
    fn drawer_and_shield_follow_the_state() {
        assert!(!S::Stopped.drawer_visible());
        assert!(!S::NoWindow.drawer_visible());
        assert!(S::InMatch.drawer_visible());
        assert!(UP.drawer_visible());
        assert_eq!(UP.shield_rect(), None);
        assert_eq!(UP_LOCATED.shield_rect(), Some(RECT));
        let saved = transition(UP_LOCATED, E::LogSaved);
        assert!(saved.drawer_visible());
        assert_eq!(saved.shield_rect(), None);
        assert_eq!(transition(UP_LOCATED, E::Dismissed).shield_rect(), None);
    }
```

### Edit 22.5: port imports
**File:** `RS/src/ports.rs`
old_str:
```
use crate::overlay_geometry::{ScreenRect, TabAnchor};
```
new_str:
```
use crate::overlay_geometry::ScreenRect;
```

### Edit 22.6: presenter port
**File:** `RS/src/ports.rs`
old_str:
```
/// Shows, moves, and hides the capture tab and Continue shield windows.
pub trait OverlayPresenter: Send + Sync {
    fn show_tab(&self, game: &WindowInfo, anchor: TabAnchor) -> Result<(), OverlayError>;
    /// Resize the tab for its expanded/collapsed content at its current anchor.
    fn set_tab_expanded(&self, expanded: bool) -> Result<(), OverlayError>;
    fn hide_tab(&self) -> Result<(), OverlayError>;
```
new_str:
```
/// Shows, moves, and hides the capture drawer and Continue shield windows.
pub trait OverlayPresenter: Send + Sync {
    fn show_drawer(&self, game: &WindowInfo) -> Result<(), OverlayError>;
    /// Resize the drawer window for the handle (closed) or the drawer (open).
    fn set_drawer_open(&self, open: bool) -> Result<(), OverlayError>;
    fn hide_drawer(&self) -> Result<(), OverlayError>;
```

### Edit 22.7: presenter header
**File:** `RS/src/platform/overlay.rs`
old_str:
```
//! Tauri-backed overlay windows: the capture tab and the Continue shield.

use std::sync::Mutex;

use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::overlay_geometry::{tab_rect, to_screen, ScreenRect, TabAnchor};
use crate::ports::{OverlayError, OverlayPresenter, WindowInfo};

pub const TAB_LABEL: &str = "capture-tab";
pub const SHIELD_LABEL: &str = "continue-shield";

pub struct TauriOverlayPresenter {
    app: AppHandle,
    tab_layout: Mutex<Option<(WindowInfo, TabAnchor)>>,
    expanded: Mutex<bool>,
}

impl TauriOverlayPresenter {
    /// Creates both overlay windows, hidden. Call from Tauri `setup`.
    pub fn new(app: &AppHandle) -> Result<Self, OverlayError> {
        // The tab takes keyboard focus when clicked (paste); the shield never needs it.
        build_overlay(app, TAB_LABEL, true)?;
        build_overlay(app, SHIELD_LABEL, false)?;
        Ok(Self { app: app.clone(), tab_layout: Mutex::new(None), expanded: Mutex::new(false) })
    }
```
new_str:
```
//! Tauri-backed overlay windows: the capture drawer and the Continue shield.

use std::sync::Mutex;

use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::overlay_geometry::{drawer_rect, to_screen, ScreenRect};
use crate::ports::{OverlayError, OverlayPresenter, WindowInfo};

pub const DRAWER_LABEL: &str = "capture-drawer";
pub const SHIELD_LABEL: &str = "continue-shield";

pub struct TauriOverlayPresenter {
    app: AppHandle,
    drawer_game: Mutex<Option<WindowInfo>>,
    open: Mutex<bool>,
}

impl TauriOverlayPresenter {
    /// Creates both overlay windows, hidden. Call from Tauri `setup`.
    pub fn new(app: &AppHandle) -> Result<Self, OverlayError> {
        // The drawer takes keyboard focus when clicked (paste); the shield never needs it.
        build_overlay(app, DRAWER_LABEL, true)?;
        build_overlay(app, SHIELD_LABEL, false)?;
        Ok(Self { app: app.clone(), drawer_game: Mutex::new(None), open: Mutex::new(false) })
    }
```

### Edit 22.8: presenter drawer methods
**File:** `RS/src/platform/overlay.rs`
old_str:
```
    fn show_tab(&self, game: &WindowInfo, anchor: TabAnchor) -> Result<(), OverlayError> {
        let expanded = *self.expanded.lock().map_err(|_| poisoned(TAB_LABEL))?;
        *self.tab_layout.lock().map_err(|_| poisoned(TAB_LABEL))? = Some((game.clone(), anchor));
        self.place(TAB_LABEL, tab_rect(game, anchor, expanded))
    }

    fn set_tab_expanded(&self, expanded: bool) -> Result<(), OverlayError> {
        *self.expanded.lock().map_err(|_| poisoned(TAB_LABEL))? = expanded;
        let layout = self.tab_layout.lock().map_err(|_| poisoned(TAB_LABEL))?.clone();
        match layout {
            Some((game, anchor)) => self.place(TAB_LABEL, tab_rect(&game, anchor, expanded)),
            None => Ok(()),
        }
    }

    fn hide_tab(&self) -> Result<(), OverlayError> {
        *self.tab_layout.lock().map_err(|_| poisoned(TAB_LABEL))? = None;
        self.hide(TAB_LABEL)
    }
```
new_str:
```
    fn show_drawer(&self, game: &WindowInfo) -> Result<(), OverlayError> {
        let open = *self.open.lock().map_err(|_| poisoned(DRAWER_LABEL))?;
        *self.drawer_game.lock().map_err(|_| poisoned(DRAWER_LABEL))? = Some(game.clone());
        self.place(DRAWER_LABEL, drawer_rect(game, open))
    }

    fn set_drawer_open(&self, open: bool) -> Result<(), OverlayError> {
        *self.open.lock().map_err(|_| poisoned(DRAWER_LABEL))? = open;
        let game = self.drawer_game.lock().map_err(|_| poisoned(DRAWER_LABEL))?.clone();
        match game {
            Some(game) => self.place(DRAWER_LABEL, drawer_rect(&game, open)),
            None => Ok(()),
        }
    }

    fn hide_drawer(&self) -> Result<(), OverlayError> {
        *self.drawer_game.lock().map_err(|_| poisoned(DRAWER_LABEL))? = None;
        self.hide(DRAWER_LABEL)
    }
```

### Edit 22.9: command
**File:** `RS/src/commands.rs`
old_str:
```
pub fn set_tab_expanded(expanded: bool, presenter: State<'_, Arc<dyn OverlayPresenter>>) -> Result<(), String> {
    presenter.set_tab_expanded(expanded).map_err(|e| e.to_string())
}
```
new_str:
```
pub fn set_drawer_open(open: bool, presenter: State<'_, Arc<dyn OverlayPresenter>>) -> Result<(), String> {
    presenter.set_drawer_open(open).map_err(|e| e.to_string())
}
```

### Edit 22.10: command registration
**File:** `RS/src/lib.rs`
old_str:
```
            commands::set_tab_expanded,
```
new_str:
```
            commands::set_drawer_open,
```

### Edit 22.11: capability window label
**File:** `RS/capabilities/default.json`
old_str:
```
  "windows": ["main", "capture-tab", "continue-shield"],
```
new_str:
```
  "windows": ["main", "capture-drawer", "continue-shield"],
```

### Edit 22.12: UI binding
**File:** `UI/src/lib/tauri.ts`
old_str:
```
export const setTabExpanded = (expanded: boolean) => invoke<void>("set_tab_expanded", { expanded });
```
new_str:
```
export const setDrawerOpen = (open: boolean) => invoke<void>("set_drawer_open", { open });
```

### Edit 22.13: interim tab import (replaced in Task 26)
**File:** `UI/src/overlay/CaptureTab.tsx`
old_str:
```
  setTabExpanded,
  submitBattleLog,
```
new_str:
```
  setDrawerOpen,
  submitBattleLog,
```

### Edit 22.14: interim tab call
**File:** `UI/src/overlay/CaptureTab.tsx`
old_str:
```
    setTabExpanded(expanded).catch((err: unknown) => setBridgeError(String(err)));
```
new_str:
```
    setDrawerOpen(expanded).catch((err: unknown) => setBridgeError(String(err)));
```

### Edit 22.15: window label route
**File:** `UI/src/main.tsx`
old_str:
```
    case "capture-tab":
```
new_str:
```
    case "capture-drawer":
```

### Edit 22.16: replace `RS/src/engine.rs` entirely
```rust
//! Overlay engine: watches the game window read-only and drives the capture
//! drawer and Continue shield. It never sends input to the game.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tracing::{info, warn};

use crate::detection::{OcrResultsProbe, ResultsChange, ResultsProbe, ResultsTracker};
use crate::events::CaptureStatus;
use crate::focus::{FocusProbe, FocusTracker};
use crate::overlay_geometry::{shield_rect, ScreenRect};
use crate::overlay_state::{transition, OverlayEvent, OverlayState, ShieldStatus};
use crate::platform::focus::WorkspaceFocusProbe;
use crate::platform::ocr::VisionTextRecognizer;
use crate::platform::permission::ScreenRecordingAccess;
use crate::platform::window::XcapGame;
use crate::ports::{FrameCapturer, OverlayPresenter, ScreenCaptureAccess, WindowInfo, WindowProvider};

/// Sleep between polls while the game window exists. A release-build poll does
/// ~100ms of find + capture + region OCR, so results show ~150ms after the label.
const POLL_FAST_MS: u64 = 50;
const POLL_IDLE_MS: u64 = 1000;
const POLL_PERMISSION_MS: u64 = 5000;
/// Every Nth poll sweeps the whole frame for the results tab instead of its region.
const FULL_FRAME_SWEEP_EVERY: u32 = 15;
const CAPTURE_STATUS_EVENT: &str = "capture-status";
pub const OVERLAY_STATE_EVENT: &str = "overlay://state";

#[derive(Debug, Clone, Serialize)]
pub struct OverlayStatePayload {
    pub state: String,
}

/// Engine state between polls. Rendering is diffed so the presenter is only
/// called when the window, visibility, or shield rect actually changes.
#[derive(Debug)]
pub struct EngineCtx {
    pub state: OverlayState,
    tracker: ResultsTracker,
    focus: FocusTracker,
    own_pid: u32,
    polls: u32,
    overlay_error: Option<String>,
    rendered_drawer: Option<WindowInfo>,
    rendered_shield: Option<(WindowInfo, ScreenRect)>,
}

impl EngineCtx {
    pub fn new(state: OverlayState, own_pid: u32) -> Self {
        Self {
            state,
            tracker: ResultsTracker::new(),
            focus: FocusTracker::new(),
            own_pid,
            polls: 0,
            overlay_error: None,
            rendered_drawer: None,
            rendered_shield: None,
        }
    }

    /// The last overlay window failure, cleared once rendering succeeds.
    pub fn overlay_error(&self) -> Option<&str> {
        self.overlay_error.as_deref()
    }

    pub fn apply(&mut self, event: OverlayEvent) {
        self.state = transition(self.state, event);
    }

    /// One read-only poll. Returns whether the game window was found.
    pub fn poll<P: OverlayPresenter + ?Sized>(
        &mut self,
        windows: &impl WindowProvider,
        frames: &impl FrameCapturer,
        probe: &impl ResultsProbe,
        focus: &impl FocusProbe,
        presenter: &P,
    ) -> bool {
        let Some(window) = windows.find_game_window() else {
            self.apply(OverlayEvent::WindowLost);
            self.tracker.reset();
            self.render(None, presenter);
            return false;
        };
        self.apply(OverlayEvent::WindowFound);
        // Detection keeps running while another app is active; only rendering is gated.
        let visible = self.focus.observe(focus.active_pid(), window.pid, self.own_pid);
        let shown = visible.then_some(&window);
        if let Some(frame) = frames.capture(&window) {
            self.polls = self.polls.wrapping_add(1);
            let full_sweep = self.polls % FULL_FRAME_SWEEP_EVERY == 0;
            let tab_visible = probe.tab_visible(&frame, full_sweep);
            // Only pay for the drawer OCR when it can matter.
            let drawer_open = !tab_visible && self.tracker.is_present() && probe.drawer_open(&frame);
            match self.tracker.observe(tab_visible, drawer_open) {
                ResultsChange::Appeared => {
                    self.apply(OverlayEvent::ResultsDetected);
                    // Show the drawer now; the Continue lookup waits for the next poll.
                    self.render(shown, presenter);
                    return true;
                }
                ResultsChange::Gone => self.apply(OverlayEvent::ResultsGone),
                ResultsChange::Unchanged => {}
            }
            if self.needs_continue() {
                if let Some(m) = probe.find_continue(&frame) {
                    self.apply(OverlayEvent::ContinueLocated(shield_rect(&window, &frame, &m)));
                }
            }
        }
        self.render(shown, presenter);
        true
    }

    fn needs_continue(&self) -> bool {
        matches!(self.state, OverlayState::Results { shield: ShieldStatus::Up, continue_rect: None })
    }

    pub fn render<P: OverlayPresenter + ?Sized>(&mut self, window: Option<&WindowInfo>, presenter: &P) {
        let mut error: Option<String> = None;
        let drawer_visible = self.state.drawer_visible();
        let drawer = window.filter(|_| drawer_visible).cloned();
        if drawer != self.rendered_drawer {
            let result = match &drawer {
                Some(w) => presenter.show_drawer(w),
                None => presenter.hide_drawer(),
            };
            match result {
                Ok(()) => self.rendered_drawer = drawer,
                Err(e) => error = Some(e.to_string()),
            }
        }
        let shield = window.zip(self.state.shield_rect()).map(|(w, r)| (w.clone(), r));
        if shield != self.rendered_shield {
            let result = match &shield {
                Some((w, rect)) => presenter.show_shield(w, *rect),
                None => presenter.hide_shield(),
            };
            match result {
                Ok(()) => self.rendered_shield = shield,
                Err(e) => error = Some(e.to_string()),
            }
        }
        // Failed calls retry every poll; only log when the error changes.
        if error != self.overlay_error {
            if let Some(e) = &error {
                warn!("overlay window: {e}");
            }
            self.overlay_error = error;
        }
    }
}

/// Background loop. `inbox` carries `LogSaved` / `Dismissed` from commands.
pub fn run(
    app: AppHandle,
    running: Arc<AtomicBool>,
    state_cell: Arc<Mutex<OverlayState>>,
    presenter: Arc<dyn OverlayPresenter>,
    inbox: Receiver<OverlayEvent>,
) {
    let game = XcapGame::new(crate::title::GAME_TITLE_HINT);
    let probe = OcrResultsProbe::new(VisionTextRecognizer);
    let focus = WorkspaceFocusProbe;
    let screen_access = ScreenRecordingAccess;
    let mut permission_requested = false;
    let mut ctx = EngineCtx::new(OverlayState::Stopped, std::process::id());
    let mut published: Option<OverlayState> = None;
    let mut published_error: Option<String> = None;

    loop {
        while let Ok(event) = inbox.try_recv() {
            ctx.apply(event);
        }
        let mut window_present = false;
        if !running.load(Ordering::Relaxed) {
            ctx.apply(OverlayEvent::Stopped);
            ctx.render(None, presenter.as_ref());
        } else {
            ctx.apply(OverlayEvent::Started);
            if screen_access.is_authorized() {
                permission_requested = false;
                window_present = ctx.poll(&game, &game, &probe, &focus, presenter.as_ref());
            } else {
                if !permission_requested {
                    screen_access.request();
                    permission_requested = true;
                }
                ctx.apply(OverlayEvent::PermissionDenied);
                ctx.render(None, presenter.as_ref());
            }
        }
        publish(&app, &state_cell, &mut published, ctx.state);
        publish_error(&app, &mut published_error, ctx.state, ctx.overlay_error());
        let sleep_ms = if window_present {
            POLL_FAST_MS
        } else if ctx.state == OverlayState::PermissionRequired {
            POLL_PERMISSION_MS
        } else {
            POLL_IDLE_MS
        };
        std::thread::sleep(Duration::from_millis(sleep_ms));
    }
}

fn publish(app: &AppHandle, state_cell: &Mutex<OverlayState>, published: &mut Option<OverlayState>, state: OverlayState) {
    if let Ok(mut cell) = state_cell.lock() {
        *cell = state;
    }
    if *published == Some(state) {
        return;
    }
    *published = Some(state);
    let status = CaptureStatus::new(state, status_message(state), None);
    info!(state = %status.state, "{}", status.message);
    if let Err(e) = app.emit(CAPTURE_STATUS_EVENT, &status) {
        warn!("failed to emit capture status: {e}");
    }
    if let Err(e) = app.emit(OVERLAY_STATE_EVENT, OverlayStatePayload { state: state.name().to_string() }) {
        warn!("failed to emit overlay state: {e}");
    }
}

/// Surfaces overlay window failures (and recovery) in the main window's status history.
fn publish_error(app: &AppHandle, published: &mut Option<String>, state: OverlayState, error: Option<&str>) {
    if published.as_deref() == error {
        return;
    }
    *published = error.map(str::to_string);
    let status = match error {
        Some(e) => CaptureStatus::new(state, "Overlay window error", Some(e.to_string())),
        None => CaptureStatus::new(state, "Overlay windows recovered", None),
    };
    if let Err(e) = app.emit(CAPTURE_STATUS_EVENT, &status) {
        warn!("failed to emit capture status: {e}");
    }
}

fn status_message(state: OverlayState) -> &'static str {
    match state {
        OverlayState::Stopped => "Capture stopped",
        OverlayState::PermissionRequired => "Screen Recording permission required",
        OverlayState::NoWindow => "Waiting for the game window",
        OverlayState::InMatch => "Watching for the results screen",
        OverlayState::Results { shield: ShieldStatus::Up, .. } => "Results screen: save your battle log",
        OverlayState::Results { shield: ShieldStatus::Saved, .. } => "Battle log saved",
        OverlayState::Results { shield: ShieldStatus::Dismissed, .. } => "Shield skipped",
    }
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use super::*;
    use crate::ports::{Frame, OverlayError, TextMatch};

    const GAME_PID: u32 = 4242;
    const OWN_PID: u32 = 7;
    const OTHER_PID: u32 = 999;

    struct FixedWindow(Option<WindowInfo>);

    impl WindowProvider for FixedWindow {
        fn find_game_window(&self) -> Option<WindowInfo> {
            self.0.clone()
        }
    }

    struct BlankFrames;

    impl FrameCapturer for BlankFrames {
        fn capture(&self, _window: &WindowInfo) -> Option<Frame> {
            Some(Frame { width: 2560, height: 1496, rgba: Vec::new() })
        }
    }

    struct FixedFocus(Cell<Option<u32>>);

    impl FocusProbe for FixedFocus {
        fn active_pid(&self) -> Option<u32> {
            self.0.get()
        }
    }

    fn active(pid: u32) -> FixedFocus {
        FixedFocus(Cell::new(Some(pid)))
    }

    #[derive(Default)]
    struct ScriptedProbe {
        tab: Cell<bool>,
        drawer: Cell<bool>,
        continue_label: Option<TextMatch>,
        continue_calls: Cell<u32>,
    }

    impl ResultsProbe for ScriptedProbe {
        fn tab_visible(&self, _frame: &Frame, _full_sweep: bool) -> bool {
            self.tab.get()
        }

        fn drawer_open(&self, _frame: &Frame) -> bool {
            self.drawer.get()
        }

        fn find_continue(&self, _frame: &Frame) -> Option<TextMatch> {
            self.continue_calls.set(self.continue_calls.get() + 1);
            self.continue_label.clone()
        }
    }

    #[derive(Default)]
    struct RecordingPresenter {
        calls: Mutex<Vec<String>>,
    }

    impl RecordingPresenter {
        fn record(&self, call: String) -> Result<(), OverlayError> {
            self.calls.lock().unwrap().push(call);
            Ok(())
        }

        fn calls(&self) -> Vec<String> {
            self.calls.lock().unwrap().clone()
        }
    }

    impl OverlayPresenter for RecordingPresenter {
        fn show_drawer(&self, _game: &WindowInfo) -> Result<(), OverlayError> {
            self.record("show_drawer".into())
        }

        fn set_drawer_open(&self, open: bool) -> Result<(), OverlayError> {
            self.record(format!("open {open}"))
        }

        fn hide_drawer(&self) -> Result<(), OverlayError> {
            self.record("hide_drawer".into())
        }

        fn show_shield(&self, _game: &WindowInfo, local: ScreenRect) -> Result<(), OverlayError> {
            self.record(format!("show_shield {},{}", local.x, local.y))
        }

        fn hide_shield(&self) -> Result<(), OverlayError> {
            self.record("hide_shield".into())
        }
    }

    fn game() -> WindowInfo {
        WindowInfo { title: "Pokemon TCG Live".into(), pid: GAME_PID, x: 0, y: 0, width: 1280, height: 748 }
    }

    fn ctx() -> EngineCtx {
        EngineCtx::new(OverlayState::NoWindow, OWN_PID)
    }

    fn poll<P: OverlayPresenter>(ctx: &mut EngineCtx, probe: &ScriptedProbe, focus: &FixedFocus, presenter: &P) -> bool {
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, probe, focus, presenter)
    }

    fn results_screen() -> ScriptedProbe {
        let continue_label = Some(TextMatch { text: "Continue".into(), x: 2000, y: 1300, width: 200, height: 40 });
        let probe = ScriptedProbe { continue_label, ..ScriptedProbe::default() };
        probe.tab.set(true);
        probe
    }

    #[test]
    fn match_shows_the_drawer_handle() {
        let presenter = RecordingPresenter::default();
        let mut ctx = ctx();
        assert!(poll(&mut ctx, &ScriptedProbe::default(), &active(GAME_PID), &presenter));
        assert_eq!(ctx.state, OverlayState::InMatch);
        assert_eq!(presenter.calls(), vec!["show_drawer"]);
    }

    #[test]
    fn results_show_the_drawer_before_any_continue_lookup() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = ctx();
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        assert_eq!(ctx.state.name(), "Results");
        assert_eq!(presenter.calls(), vec!["show_drawer"]);
        assert_eq!(probe.continue_calls.get(), 0);
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        assert_eq!(presenter.calls(), vec!["show_drawer", "show_shield 930,638"]);
        assert_eq!(probe.continue_calls.get(), 1);
    }

    #[test]
    fn repeated_polls_do_not_re_render() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = ctx();
        for _ in 0..5 {
            poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        }
        assert_eq!(presenter.calls().len(), 2);
    }

    #[test]
    fn open_battle_log_drawer_keeps_the_shield_up() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = ctx();
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        probe.tab.set(false);
        probe.drawer.set(true);
        for _ in 0..5 {
            poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        }
        assert_eq!(ctx.state.name(), "Results");
        assert!(ctx.state.shield_rect().is_some());
    }

    #[test]
    fn saving_lowers_the_shield_and_keeps_the_drawer() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = ctx();
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        ctx.apply(OverlayEvent::LogSaved);
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        assert_eq!(presenter.calls()[2..], ["hide_shield"]);
    }

    #[test]
    fn results_gone_hides_the_shield() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = ctx();
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        probe.tab.set(false);
        for _ in 0..3 {
            poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        }
        assert_eq!(ctx.state, OverlayState::InMatch);
        assert_eq!(presenter.calls()[2..], ["hide_shield"]);
    }

    #[test]
    fn unlocated_continue_shows_only_the_drawer() {
        let presenter = RecordingPresenter::default();
        let probe = ScriptedProbe::default();
        probe.tab.set(true);
        let mut ctx = ctx();
        for _ in 0..3 {
            poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        }
        assert_eq!(presenter.calls(), vec!["show_drawer"]);
    }

    #[test]
    fn window_lost_hides_everything() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = ctx();
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        assert!(!ctx.poll(&FixedWindow(None), &BlankFrames, &probe, &active(GAME_PID), &presenter));
        assert_eq!(ctx.state, OverlayState::NoWindow);
        assert_eq!(presenter.calls()[2..], ["hide_drawer", "hide_shield"]);
    }

    #[test]
    fn another_active_app_hides_the_overlays_but_detection_continues() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let focus = active(OTHER_PID);
        let mut ctx = ctx();
        poll(&mut ctx, &probe, &focus, &presenter);
        poll(&mut ctx, &probe, &focus, &presenter);
        assert!(ctx.state.shield_rect().is_some());
        assert!(presenter.calls().is_empty());
        focus.0.set(Some(GAME_PID));
        poll(&mut ctx, &probe, &focus, &presenter);
        assert_eq!(presenter.calls(), vec!["show_drawer", "show_shield 930,638"]);
    }

    #[test]
    fn clicking_into_our_overlay_keeps_it_visible() {
        let presenter = RecordingPresenter::default();
        let focus = active(GAME_PID);
        let mut ctx = ctx();
        poll(&mut ctx, &ScriptedProbe::default(), &focus, &presenter);
        focus.0.set(Some(OWN_PID));
        poll(&mut ctx, &ScriptedProbe::default(), &focus, &presenter);
        assert_eq!(presenter.calls(), vec!["show_drawer"]);
    }

    #[test]
    fn switching_to_another_app_hides_the_overlays() {
        let presenter = RecordingPresenter::default();
        let focus = active(GAME_PID);
        let mut ctx = ctx();
        poll(&mut ctx, &ScriptedProbe::default(), &focus, &presenter);
        focus.0.set(Some(OTHER_PID));
        poll(&mut ctx, &ScriptedProbe::default(), &focus, &presenter);
        assert_eq!(presenter.calls(), vec!["show_drawer", "hide_drawer"]);
    }

    struct FlakyPresenter {
        failing: AtomicBool,
    }

    impl FlakyPresenter {
        fn result(&self) -> Result<(), OverlayError> {
            if self.failing.load(Ordering::Relaxed) {
                Err(OverlayError::WindowUnavailable { label: "capture-drawer" })
            } else {
                Ok(())
            }
        }
    }

    impl OverlayPresenter for FlakyPresenter {
        fn show_drawer(&self, _game: &WindowInfo) -> Result<(), OverlayError> {
            self.result()
        }

        fn set_drawer_open(&self, _open: bool) -> Result<(), OverlayError> {
            self.result()
        }

        fn hide_drawer(&self) -> Result<(), OverlayError> {
            self.result()
        }

        fn show_shield(&self, _game: &WindowInfo, _local: ScreenRect) -> Result<(), OverlayError> {
            self.result()
        }

        fn hide_shield(&self) -> Result<(), OverlayError> {
            self.result()
        }
    }

    #[test]
    fn overlay_errors_are_recorded_then_cleared() {
        let presenter = FlakyPresenter { failing: AtomicBool::new(true) };
        let mut ctx = ctx();
        poll(&mut ctx, &ScriptedProbe::default(), &active(GAME_PID), &presenter);
        assert_eq!(ctx.overlay_error(), Some("overlay window `capture-drawer` is unavailable"));
        presenter.failing.store(false, Ordering::Relaxed);
        poll(&mut ctx, &ScriptedProbe::default(), &active(GAME_PID), &presenter);
        assert_eq!(ctx.overlay_error(), None);
    }
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet && cargo build --quiet --examples
cd ../ui && pnpm test && pnpm typecheck && pnpm lint
# Expected: all pass, incl. 12 engine tests
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): drive a focus-gated bottom-left drawer and show it before the Continue lookup"
```

---

## Task 23: Making the main window optional ✅

**Files:** `RS/tauri.conf.json`, `RS/src/lib.rs`

Window lifecycle glue: compile-checked here, verified live (Dock reopen, close hides, ⌘Q quits,
shown at launch without Screen Recording).

### Edit 23.1: hidden at launch
**File:** `RS/tauri.conf.json`
old_str:
```
        "label": "main",
        "title": "PTCGL Tracker",
```
new_str:
```
        "label": "main",
        "title": "PTCGL Tracker",
        "visible": false,
```

### Edit 23.2: imports
**File:** `RS/src/lib.rs`
old_str:
```
    use crate::platform::overlay::TauriOverlayPresenter;
    use crate::platform::store::FsLogStore;
    use crate::ports::OverlayPresenter;
```
new_str:
```
    use crate::platform::overlay::TauriOverlayPresenter;
    use crate::platform::permission::ScreenRecordingAccess;
    use crate::platform::store::FsLogStore;
    use crate::ports::{OverlayPresenter, ScreenCaptureAccess};
```

### Edit 23.3: closing hides
**File:** `RS/src/lib.rs`
old_str:
```
        // Hidden overlay windows would otherwise keep the app alive with no way back in.
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
                window.app_handle().exit(0);
            }
        })
```
new_str:
```
        // The drawer is the everyday UI; closing the main window only hides it (⌘Q quits).
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
```

### Edit 23.4: shown at launch only to explain a missing permission
**File:** `RS/src/lib.rs`
old_str:
```
            let presenter: Arc<dyn OverlayPresenter> = Arc::new(TauriOverlayPresenter::new(app.handle())?);
            app.manage(presenter.clone());
```
new_str:
```
            let presenter: Arc<dyn OverlayPresenter> = Arc::new(TauriOverlayPresenter::new(app.handle())?);
            app.manage(presenter.clone());
            if !ScreenRecordingAccess.is_authorized() {
                show_main(app.handle());
            }
```

### Edit 23.5: Dock icon reopens it
**File:** `RS/src/lib.rs`
old_str:
```
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
```
new_str:
```
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                show_main(_app);
            }
        });
}

fn show_main(app: &tauri::AppHandle) {
    use tauri::Manager;

    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.set_focus();
    }
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet && cargo build --quiet
# Expected: all pass, no warnings
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): hide the main window by default and reopen it from the Dock"
```

---

## Task 24: Adding the paste and drawer reducers ✅

**Files:** `UI/src/lib/paste-box.test.ts` (new), `UI/src/lib/paste-box.ts` (new),
`UI/src/lib/capture-drawer.test.ts` (new), `UI/src/lib/capture-drawer.ts` (new)

RED: write both test files, run `pnpm test` (module-not-found), then add the modules.

### Edit 24.1: new file `UI/src/lib/paste-box.test.ts`
```ts
import { describe, expect, it } from "vitest";

import { actionForOutcome, ALREADY_SAVED_MESSAGE, initialPaste, isBlank, pasteReducer } from "./paste-box";

const filled = pasteReducer(initialPaste, { text: "Setup", type: "edit" });

describe("pasteReducer", () => {
  it("edits the text", () => {
    expect(filled.text).toBe("Setup");
  });
  it("refuses to submit blank text", () => {
    expect(pasteReducer(initialPaste, { type: "submit" })).toEqual({
      error: "Paste your battle log first.",
      submitting: false,
      text: "",
    });
  });
  it("submits non-blank text", () => {
    expect(pasteReducer(filled, { type: "submit" })).toEqual({ error: null, submitting: true, text: "Setup" });
  });
  it("shows a failure inline and keeps the text", () => {
    const submitting = pasteReducer(filled, { type: "submit" });
    expect(pasteReducer(submitting, { message: "nope", type: "failed" })).toEqual({
      error: "nope",
      submitting: false,
      text: "Setup",
    });
  });
  it("resets after a save", () => {
    expect(pasteReducer(pasteReducer(filled, { type: "submit" }), { type: "saved" })).toEqual(initialPaste);
  });
  it("editing clears the error", () => {
    const errored = pasteReducer(initialPaste, { type: "submit" });
    expect(pasteReducer(errored, { text: "a", type: "edit" }).error).toBeNull();
  });
});

describe("isBlank", () => {
  it("treats whitespace as blank", () => {
    expect(isBlank("  \n")).toBe(true);
    expect(isBlank("Setup")).toBe(false);
  });
});

describe("actionForOutcome", () => {
  it("treats a new save as saved", () => {
    expect(actionForOutcome({ kind: "saved", path: "/x" }, "Results")).toEqual({ type: "saved" });
  });
  it("rejects a re-pasted log while this match is unsaved", () => {
    expect(actionForOutcome({ kind: "alreadySaved" }, "Results")).toEqual({ message: ALREADY_SAVED_MESSAGE, type: "failed" });
    expect(actionForOutcome({ kind: "alreadySaved" }, "InMatch")).toEqual({ message: ALREADY_SAVED_MESSAGE, type: "failed" });
  });
  it("accepts a re-paste once this match is saved", () => {
    expect(actionForOutcome({ kind: "alreadySaved" }, "Saved")).toEqual({ type: "saved" });
  });
});
```

### Edit 24.2: new file `UI/src/lib/capture-drawer.test.ts`
```ts
import { describe, expect, it } from "vitest";

import { nextDrawerOpen } from "./capture-drawer";

describe("nextDrawerOpen", () => {
  it("opens on entering the results screen", () => {
    expect(nextDrawerOpen("InMatch", "Results", false)).toBe(true);
  });
  it("opens when the app starts on the results screen", () => {
    expect(nextDrawerOpen(null, "Results", false)).toBe(true);
  });
  it("stays closed if the player closed it on the same results screen", () => {
    expect(nextDrawerOpen("Results", "Results", false)).toBe(false);
  });
  it("closes after a save", () => {
    expect(nextDrawerOpen("Results", "Saved", true)).toBe(false);
  });
  it("keeps the player's choice otherwise", () => {
    expect(nextDrawerOpen("Results", "Dismissed", true)).toBe(true);
    expect(nextDrawerOpen("Saved", "InMatch", false)).toBe(false);
    expect(nextDrawerOpen("InMatch", "InMatch", true)).toBe(true);
  });
});
```

### Edit 24.3: new file `UI/src/lib/paste-box.ts`
```ts
import type { SubmitOutcome } from "./tauri";

export type PasteAction =
  | { message: string; type: "failed" }
  | { text: string; type: "edit" }
  | { type: "saved" }
  | { type: "submit" };

export interface PasteModel {
  error: null | string;
  submitting: boolean;
  text: string;
}

export const ALREADY_SAVED_MESSAGE = "That log was already saved. Export this match's battle log and paste it.";

export const initialPaste: PasteModel = { error: null, submitting: false, text: "" };

/** A re-paste only counts as success once this match's log is saved. */
export function actionForOutcome(outcome: SubmitOutcome, overlayState: null | string): PasteAction {
  if (outcome.kind === "alreadySaved" && overlayState !== "Saved") {
    return { message: ALREADY_SAVED_MESSAGE, type: "failed" };
  }
  return { type: "saved" };
}

export function isBlank(text: string): boolean {
  return text.trim() === "";
}

export function pasteReducer(model: PasteModel, action: PasteAction): PasteModel {
  switch (action.type) {
    case "edit":
      return { ...model, error: null, text: action.text };
    case "failed":
      return { ...model, error: action.message, submitting: false };
    case "saved":
      return initialPaste;
    case "submit":
      return isBlank(model.text)
        ? { ...model, error: "Paste your battle log first." }
        : { ...model, error: null, submitting: true };
  }
}
```

### Edit 24.4: new file `UI/src/lib/capture-drawer.ts`
```ts
/**
 * Whether the drawer should be open after the overlay state changes: it opens
 * once on entering the results screen and closes after a save; otherwise the
 * player's choice stands.
 */
export function nextDrawerOpen(previousState: null | string, nextState: string, open: boolean): boolean {
  if (nextState === previousState) return open;
  if (nextState === "Results") return true;
  if (nextState === "Saved") return false;
  return open;
}
```

### Test
```bash
cd apps/battle-log-capture/ui && pnpm test && pnpm typecheck && pnpm lint
# Expected: all pass (run `npx eslint --fix src` first if perfectionist ordering complains)
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture-ui): add paste-box and drawer-open reducers"
```

---

## Task 25: Adding the paste box to App ✅

**Files:** `UI/src/lib/use-overlay-state.ts` (new), `UI/src/components/PasteBox.tsx` (new), `UI/src/App.tsx`

### Edit 25.1: new file `UI/src/lib/use-overlay-state.ts`
```ts
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";

import { getCaptureState, OVERLAY_STATE_EVENT, type OverlayStateEvent } from "./tauri";

/** The engine's overlay state name, kept live from `overlay://state`. */
export function useOverlayState(): { error: null | string; state: null | string } {
  const [state, setState] = useState<null | string>(null);
  const [error, setError] = useState<null | string>(null);

  useEffect(() => {
    getCaptureState()
      // An event may already have delivered a newer state.
      .then((initial) => setState((current) => current ?? initial))
      .catch((err: unknown) => setError(String(err)));
    const unlisten = listen<OverlayStateEvent>(OVERLAY_STATE_EVENT, (event) => setState(event.payload.state));
    unlisten.catch((err: unknown) => setError(String(err)));
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  return { error, state };
}
```

### Edit 25.2: new file `UI/src/components/PasteBox.tsx`
```tsx
import { Button, Callout, Field, Panel, Textarea } from "@pokedojo/ui";
import { useReducer, useRef } from "react";

import { actionForOutcome, initialPaste, isBlank, pasteReducer } from "../lib/paste-box";
import { submitBattleLog } from "../lib/tauri";
import { useOverlayState } from "../lib/use-overlay-state";

const TEXTAREA_ID = "battle-log";

export function PasteBox() {
  const [model, dispatch] = useReducer(pasteReducer, initialPaste);
  const { error: bridgeError, state } = useOverlayState();
  // Classify outcomes against the state when the response arrives, not when Save was clicked.
  const stateRef = useRef<null | string>(null);
  stateRef.current = state;

  const submit = () => {
    dispatch({ type: "submit" });
    if (isBlank(model.text)) return;
    submitBattleLog(model.text)
      .then((outcome) => dispatch(actionForOutcome(outcome, stateRef.current)))
      .catch((err: unknown) => dispatch({ message: String(err), type: "failed" }));
  };

  return (
    <Panel className="p-4">
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field
          description="In the game: Battle Log → Export, then paste here (⌘V)."
          error={model.error}
          htmlFor={TEXTAREA_ID}
          label="Save battle log"
        >
          <Textarea
            className="h-32 font-mono text-xs"
            disabled={model.submitting}
            id={TEXTAREA_ID}
            onChange={(event) => dispatch({ text: event.target.value, type: "edit" })}
            placeholder="Paste the exported battle log"
            value={model.text}
          />
        </Field>
        {bridgeError !== null ? <Callout variant="critical">{bridgeError}</Callout> : null}
        <Button isLoading={model.submitting} size="sm" type="submit">
          Save
        </Button>
      </form>
    </Panel>
  );
}
```

### Edit 25.3: import
**File:** `UI/src/App.tsx`
old_str:
```
import { LogsBrowser } from "./components/LogsBrowser";
```
new_str:
```
import { LogsBrowser } from "./components/LogsBrowser";
import { PasteBox } from "./components/PasteBox";
```

### Edit 25.4: paste box first
**File:** `UI/src/App.tsx`
old_str:
```
      <StatusPanel />

      <LogsBrowser />
```
new_str:
```
      <PasteBox />

      <StatusPanel />

      <LogsBrowser />
```

### Test
```bash
cd apps/battle-log-capture/ui && pnpm test && pnpm typecheck && pnpm lint && pnpm build
# Expected: all pass
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture-ui): put the paste box at the top of the app UI"
```

---

## Task 26: Building the slide-out drawer ✅

**Files:** `UI/src/overlay/CaptureDrawer.tsx` (new), `UI/src/main.tsx`; delete
`UI/src/overlay/CaptureTab.tsx`, `UI/src/lib/capture-tab.ts`, `UI/src/lib/capture-tab.test.ts`

### Edit 26.1: new file `UI/src/overlay/CaptureDrawer.tsx`
```tsx
import { Button, Callout, cn } from "@pokedojo/ui";
import { useEffect, useRef, useState } from "react";

import { App } from "../App";
import { nextDrawerOpen } from "../lib/capture-drawer";
import { setDrawerOpen } from "../lib/tauri";
import { useOverlayState } from "../lib/use-overlay-state";

/** Matches the panel's `duration-200` slide. */
const SLIDE_MS = 200;

export function CaptureDrawer() {
  const { error: bridgeError, state } = useOverlayState();
  const [open, setOpen] = useState(false);
  // `mounted` renders the panel and `shown` slides it in. The window grows before the
  // slide-in and shrinks after the slide-out, so no transparent area blocks the game.
  const [mounted, setMounted] = useState(false);
  const [shown, setShown] = useState(false);
  const [resizeError, setResizeError] = useState<null | string>(null);
  const previousState = useRef<null | string>(null);

  useEffect(() => {
    if (state === null) return;
    const previous = previousState.current;
    previousState.current = state;
    setOpen((current) => nextDrawerOpen(previous, state, current));
  }, [state]);

  useEffect(() => {
    if (open) {
      let cancelled = false;
      setMounted(true);
      setDrawerOpen(true)
        .then(() => {
          if (!cancelled) requestAnimationFrame(() => setShown(true));
        })
        .catch((err: unknown) => setResizeError(String(err)));
      return () => {
        cancelled = true;
      };
    }
    setShown(false);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setDrawerOpen(false).catch((err: unknown) => setResizeError(String(err)));
    }, SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!mounted) {
    const saved = state === "Saved";
    return (
      <div className="flex h-screen w-screen">
        <Button className="h-full w-full" onClick={() => setOpen(true)} size="sm" variant={saved ? "positive" : "brand"}>
          {saved ? "Battle log saved" : "Battle log"}
        </Button>
      </div>
    );
  }

  const error = resizeError ?? bridgeError;
  return (
    <aside
      className={cn(
        "flex h-screen w-screen flex-col border-r border-border bg-background transition-transform duration-200",
        shown ? "translate-x-0" : "-translate-x-full",
      )}
    >
      <div className="flex items-center justify-end border-b border-border p-2">
        <Button onClick={() => setOpen(false)} size="sm" variant="ghost">
          Close
        </Button>
      </div>
      {error !== null ? <Callout variant="critical">{error}</Callout> : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <App />
      </div>
    </aside>
  );
}
```

### Edit 26.2: route import
**File:** `UI/src/main.tsx`
old_str:
```
import { CaptureTab } from "./overlay/CaptureTab";
```
new_str:
```
import { CaptureDrawer } from "./overlay/CaptureDrawer";
```

### Edit 26.3: route
**File:** `UI/src/main.tsx`
old_str:
```
      return <CaptureTab />;
```
new_str:
```
      return <CaptureDrawer />;
```

### Edit 26.4: delete the tab
```bash
cd apps/battle-log-capture/ui/src && git rm -q overlay/CaptureTab.tsx lib/capture-tab.ts lib/capture-tab.test.ts
```

### Test
```bash
cd apps/battle-log-capture/ui && pnpm test && pnpm typecheck && pnpm lint && pnpm build
cd ../src-tauri && cargo build --quiet
# Expected: all pass
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture-ui): replace the tab with a slide-out drawer holding the whole app"
```

---

## After Task 26

1. Mark tasks 16–26 ✅ above; commit `docs(capture): mark revision 2 tasks done`.
2. Review loop (code-review skill, AUTHORSHIP=self): fresh sub-agent verdict over
   `git diff fe0cf4f6..HEAD`; fix Critical/Important (TDD where testable); repeat until a round
   returns none.
3. Launch for the user's live test with a **release** build:
   `cd apps/battle-log-capture/ui && pnpm build && cd ../src-tauri && cargo run --release`.

### Revision 2 review log

- Round 1 (verdict sub-agent): drawer stayed open after leaving results unsaved → closes on leaving
  results (cfb2a5f5); Start/Stop stale across main window and drawer → `capture://running` event
  (0fd94dec); unknown game pid disabled overlays → `pid: Option<u32>`, fail open, warn once
  (f0ada645). Deferred to live test: `place` resize/move flicker.
- Round 2: emit failure rolled back the toggle label; initial load could overwrite a newer event
  (cf16d413).
- Round 3: stopping on the results screen left the tracker present, so resuming never re-raised
  Results → `EngineCtx::pause` resets it; drawer resize error now clears (208edf96).
- Round 4: clean (no Critical/Important/Minor).

### Revised manual checklist (Task 15)

1. Detection delay: the drawer opens ~0.1–0.2s after the results screen's Battle Log label
   appears; the shield follows one poll later.
2. Handle sits at the game's bottom-left; open/close slides; Esc and Close close it.
3. Focus: switch to another app → handle, drawer, shield hide; back to the game → they return;
   click into the drawer → they stay.
4. Auto-open on results without stealing focus; click the paste box, ⌘V, Save → shield drops,
   drawer closes, handle shows "Battle log saved". Closing the drawer early leaves it closed
   until the next results screen.
5. Main window: hidden at launch; Dock icon opens it; closing hides; ⌘Q quits.
6. Shield: Skip works on the non-focusable shield; stale re-paste keeps it up.
7. Window moves, fullscreen, second monitor: overlays follow.

---

# Revision 3 — Task Breakdown (Pass 1)

Spec: `docs/specs/battle-log-capture-overlay.md` § Revision 3. Tasks continue numbering.

### Primitives
- **Task 27: Adding a `Tabs` primitive** — `packages/ui/src/components/Tabs.tsx` (+ test, story, index export). Roving-focus tablist (ARIA `tablist`/`tab`/`tabpanel`, ←/→/Home/End). Depends: none.
- **Task 28: Adding a `Menu` primitive** — `packages/ui/src/components/Menu.tsx` (+ test, story, export). Overflow trigger + `menu`/`menuitem`, Esc/↑/↓, closes on select/outside click. Depends: none.

### Engine (Rust)
- **Task 29: Removing Start/Stop** — `overlay_state.rs`, `engine.rs`, `commands.rs`, `lib.rs`, `ui/src/lib/tauri.ts`, `ui/src/App.tsx`, `capture-status.ts`. Drop `Stopped`/`Started`, the running flag and its commands/event; initial state `NoWindow`. Depends: none.
- **Task 30: Adding `SaveUndone` and prompt-gated shield** — `overlay_state.rs`. `Results{Saved}→Results{Up}`; `shield_rect(prompts)`. Depends: 29.
- **Task 31: Adding prompt and clipboard settings** — `settings.rs`, `commands.rs` (`save_settings` emits `settings://changed`), shared `Arc<RwLock<Settings>>` in `lib.rs`. Old files load with defaults. Depends: 29.
- **Task 32: Gating auto-open and the shield on `prompt_after_match`** — `engine.rs`, `ui/src/lib/capture-drawer.ts`. Depends: 30, 31.
- **Task 33: Hiding overlays while the game window moves** — `engine.rs` (bounds changed on consecutive polls → hidden until stable). Depends: 29.
- **Task 34: Adding the `ClipboardProbe` port and `ClipboardWatch`** — new `clipboard.rs` (pure watch + trait + error), unit tests. Depends: none.
- **Task 35: Implementing the macOS clipboard probe** — new `platform/clipboard.rs` (`changeCount`, concealed/transient types, `accessBehavior`), `Cargo.toml` features. Manual check that `changeCount` doesn't prompt. Depends: 34.
- **Task 36: Wiring clipboard auto-save into the engine** — `engine.rs`, `events.rs` (`overlay://state` gains `autosaved`/`path`), fake-probe engine tests (stale clipboard ignored, concealed ignored, setting off never reads, unfocused never reads). Depends: 31, 34.
- **Task 37: Adding undo, delete, and reveal** — `dedupe.rs` (`forget`), `logs.rs` (`trash_log`, `reveal_log` via `trash` crate / `open -R`), `sink.rs` (remember last auto-save), `commands.rs` (`undo_last_save`, `delete_log`, `reveal_log`). Depends: 30, 36.
- **Task 38: Adding the folder picker and diagnostics commands** — `tauri-plugin-dialog`, `commands.rs` (`pick_output_dir`, `copy_diagnostics`), capabilities. Depends: 31.
- **Task 39: Adding the tray** — **Dropped during implementation (reverted):** the drawer handle is the single entry point; see the spec's "No tray". Original scope: `lib.rs` + new `tray.rs` (status line, two checkboxes synced via `settings://changed`, Open, Open logs folder, Quit), `tray-icon` feature. Depends: 31.
- **Task 40: Detecting first run** — `settings.rs` (`exists()`), `lib.rs` (show main when no settings file), `commands.rs` (`is_first_run`). Depends: 31.

### UI
- **Task 41: Deriving match rows** — add `@pokedojo/logic` dep; new `ui/src/lib/match-row.ts` (+ test): W/L/—, opponent, prizes, relative time, unparseable/missing-name fallback. Depends: none.
- **Task 42: Building the Matches tab** — `components/MatchList.tsx` replaces `LogsBrowser.tsx`: rows, detail with "View raw log", `Menu` actions (Copy Battle Log, Show in Finder, Delete… with `ConfirmDialog`), empty/loading/error states. Depends: 28, 37, 41.
- **Task 43: Building the Settings tab** — `components/SettingsTab.tsx` replaces `SettingsForm.tsx`: player name, folder picker + Show in Finder, two `Switch`es, clipboard privacy note, macOS access-state messaging. Depends: 31, 35, 38.
- **Task 44: Building the Help tab** — `components/HelpTab.tsx` from `StatusPanel.tsx`: permission + Open System Settings, detection health, event history, Copy diagnostic report, attention dot source. Depends: 38.
- **Task 45: Building the match card** — `components/MatchCard.tsx` from `PasteBox.tsx`: results-only; clipboard vs paste copy; Saved · vs opp · Undo (8s); ⌘↵. Depends: 36, 37, 41.
- **Task 46: Assembling the hub** — new `Hub.tsx` (header + status chip + match card + `Tabs`) replaces `App.tsx`; `main.tsx` routing; `CaptureDrawer` renders `Hub`. Depends: 27, 42–45.
- **Task 47: Restyling the handle and shield** — `overlay/CaptureDrawer.tsx` (labels per state, one pulse, reduced motion, click focuses paste box, a11y labels), `overlay/ContinueShield.tsx` ("Save your Battle Log first" / "Continue without saving"), `capture-status.ts` labels. Depends: 32.
- **Task 48: Building first-run setup** — `components/SetupFlow.tsx` (permission → player name → clipboard opt-in → done), `main.tsx` gate. Depends: 40, 43.

### Verification
- **Task 49: Verifying against the live game (release build)** — spec manual checklist incl. Revision 3 items; record PTCGL's fullscreen modes on macOS (Windows recorded when that port is built). Depends: all.


---

# Revision 3 — Pass 2, PR 1 (Tasks 27–40): primitives + engine

`PUI` = `packages/ui`. `RS` / `UI` as above. Each task is TDD: write the test edits first, run
them red, then the implementation edits, then the Test block green.

Deviations from the spec's sketch, decided while reading the code:
- `logs.rs` keeps `Result<_, String>` (every existing command maps errors to `String`); no
  `LogFileError` enum.
- `undo_last_save(path)` takes the saved path from `overlay://state` instead of tracking it
  engine-side; the path is reduced to a bare file name and resolved inside the output dir, so it
  is exactly as safe as `delete_log`.
- `copy_diagnostics` becomes `get_diagnostics`: Rust returns the system half (version, OS,
  state, permission, clipboard access, toggles, log count); the Help tab appends its event
  history and copies the result.
- Reveal / open folder use `tauri-plugin-opener` (cross-platform `reveal_item_in_dir`,
  `open_path`) instead of shelling out to `open -R`. Pinned `~2.5`: 2.6+ needs rustc
  1.90 and the toolchain is 1.86. `trash` 5.2.9 needs 1.85.
- `ClipboardProbe` also reports `access()` (macOS `accessBehavior`), so a denied clipboard is
  detected without a read.

---

## Task 27: Adding a `Tabs` primitive

Thin styled wrappers over react-aria-components (roving focus, ←/→/Home/End, ARIA roles).

### Edit 27.1: new file `PUI/src/components/Tabs.test.tsx`
```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Tab, TabList, TabPanel, Tabs } from "./Tabs";

function Demo() {
  return (
    <Tabs>
      <TabList aria-label="Sections">
        <Tab id="matches">Matches</Tab>
        <Tab id="settings">Settings</Tab>
      </TabList>
      <TabPanel id="matches">Match rows</TabPanel>
      <TabPanel id="settings">Settings form</TabPanel>
    </Tabs>
  );
}

describe("Tabs", () => {
  it("selects the first tab and shows its panel", () => {
    render(<Demo />);
    expect(screen.getByRole("tab", { name: "Matches" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Match rows");
  });

  it("moves selection with the arrow keys", async () => {
    render(<Demo />);
    await userEvent.click(screen.getByRole("tab", { name: "Matches" }));
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Settings" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Settings form");
  });

  it("uses semantic text tokens", () => {
    render(<Demo />);
    expect(screen.getByRole("tab", { name: "Settings" }).className).toMatch(/text-content-secondary/);
  });
});
```

### Edit 27.2: new file `PUI/src/components/Tabs.tsx`
```tsx
import {
  Tab as RACTab,
  TabList as RACTabList,
  type TabListProps as RACTabListProps,
  TabPanel as RACTabPanel,
  type TabPanelProps as RACTabPanelProps,
  type TabProps as RACTabProps,
  Tabs as RACTabs,
  type TabsProps as RACTabsProps,
} from "react-aria-components";

import { cn } from "../lib/utils";

type WithClassName<P> = Omit<P, "className"> & { className?: string };

export type TabsProps = WithClassName<RACTabsProps>;
export type TabListProps<T extends object> = WithClassName<RACTabListProps<T>>;
export type TabProps = WithClassName<RACTabProps>;
export type TabPanelProps = WithClassName<RACTabPanelProps>;

/** Accessible tabs built on react-aria-components. Compose `TabList` › `Tab`, then `TabPanel`s. */
export function Tabs({ className, ...props }: TabsProps) {
  return <RACTabs className={cn("flex min-h-0 flex-col", className)} {...props} />;
}

export function TabList<T extends object>({ className, ...props }: TabListProps<T>) {
  return <RACTabList className={cn("flex gap-1 border-b border-border px-2", className)} {...props} />;
}

export function Tab({ className, ...props }: TabProps) {
  return (
    <RACTab
      className={cn(
        "relative -mb-px flex cursor-default items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm font-medium text-content-secondary outline-none transition-colors",
        "hover:text-content-primary data-[selected]:border-brand data-[selected]:text-content-primary",
        "data-[focus-visible]:rounded-sm data-[focus-visible]:ring-2 data-[focus-visible]:ring-ring data-[disabled]:opacity-50",
        className
      )}
      {...props}
    />
  );
}

export function TabPanel({ className, ...props }: TabPanelProps) {
  return (
    <RACTabPanel
      className={cn("min-h-0 flex-1 overflow-y-auto outline-none data-[focus-visible]:ring-2 data-[focus-visible]:ring-ring", className)}
      {...props}
    />
  );
}
```

### Edit 27.3: new file `PUI/src/components/Tabs.stories.tsx`
```tsx
import type { Meta, StoryObj } from "@storybook/react";

import { Tab, TabList, TabPanel, Tabs } from "./Tabs";

const meta: Meta<typeof Tabs> = {
  component: Tabs,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Tabs",
};

export default meta;
type Story = StoryObj<typeof Tabs>;

export const Default: Story = {
  render: () => (
    <Tabs className="w-80">
      <TabList aria-label="Sections">
        <Tab id="matches">Matches</Tab>
        <Tab id="settings">Settings</Tab>
        <Tab id="help">
          Help <span aria-label="Needs attention" className="h-1.5 w-1.5 rounded-full bg-status-critical" />
        </Tab>
      </TabList>
      <TabPanel className="p-3 text-sm text-content-secondary" id="matches">Match rows</TabPanel>
      <TabPanel className="p-3 text-sm text-content-secondary" id="settings">Settings form</TabPanel>
      <TabPanel className="p-3 text-sm text-content-secondary" id="help">Help</TabPanel>
    </Tabs>
  ),
};
```

### Edit 27.4: export
**File:** `PUI/src/index.ts`
old_str:
```
export * from "./components/Switch";
```
new_str:
```
export * from "./components/Switch";
export * from "./components/Tabs";
```

### Test
```bash
cd packages/ui && pnpm vitest run src/components/Tabs.test.tsx && pnpm typecheck && pnpm lint
```

### Commit
```bash
git add -A packages/ui && git commit -m "feat(ui): add a Tabs primitive"
```

---

## Task 28: Adding a `Menu` primitive

An overflow (⋯) menu: react-aria `MenuTrigger` + `Popover` + `Menu`. The trigger is a RAC
`Button` (a plain `<button>` can't receive RAC press events) styled like `Button` ghost/sm.

### Edit 28.1: new file `PUI/src/components/Menu.test.tsx`
```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Menu, MenuItem } from "./Menu";

describe("Menu", () => {
  it("opens from its labelled trigger and runs the chosen action", async () => {
    const onCopy = vi.fn();
    render(
      <Menu label="Match actions">
        <MenuItem onAction={onCopy}>Copy Battle Log</MenuItem>
        <MenuItem tone="critical">Delete…</MenuItem>
      </Menu>,
    );
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Match actions" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: "Copy Battle Log" }));
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("marks destructive items with the critical token", async () => {
    render(
      <Menu label="Match actions">
        <MenuItem tone="critical">Delete…</MenuItem>
      </Menu>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Match actions" }));
    expect(screen.getByRole("menuitem", { name: "Delete…" }).className).toMatch(/text-status-critical/);
  });
});
```

### Edit 28.2: new file `PUI/src/components/Menu.tsx`
```tsx
import { MoreHorizontal } from "lucide-react";
import React from "react";
import {
  Button as RACButton,
  Menu as RACMenu,
  MenuItem as RACMenuItem,
  type MenuItemProps as RACMenuItemProps,
  MenuTrigger,
  Popover,
} from "react-aria-components";

import { cn } from "../lib/utils";

export interface MenuProps {
  children: React.ReactNode;
  className?: string;
  /** Accessible name for the icon-only trigger, e.g. "Match actions". */
  label: string;
  placement?: "bottom end" | "bottom start" | "top end" | "top start";
}

/** Overflow (⋯) menu: keyboard navigable, closes on select, Esc, or outside click. */
export function Menu({ children, className, label, placement = "bottom end" }: MenuProps) {
  return (
    <MenuTrigger>
      <RACButton
        aria-label={label}
        className={cn(
          "inline-flex h-8 w-8 items-center justify-center rounded-md text-content-secondary transition-colors outline-none",
          "hover:bg-accent hover:text-accent-foreground data-[focus-visible]:ring-2 data-[focus-visible]:ring-ring data-[disabled]:opacity-50",
          className
        )}
      >
        <MoreHorizontal aria-hidden className="h-4 w-4" />
      </RACButton>
      <Popover
        className="min-w-44 rounded-lg border border-border bg-surface-raised p-1 shadow-lg outline-none"
        placement={placement}
      >
        <RACMenu className="outline-none">{children}</RACMenu>
      </Popover>
    </MenuTrigger>
  );
}

export interface MenuItemProps extends Omit<RACMenuItemProps, "className"> {
  className?: string;
  tone?: "critical" | "default";
}

export function MenuItem({ className, tone = "default", ...props }: MenuItemProps) {
  return (
    <RACMenuItem
      className={cn(
        "flex cursor-default items-center gap-2 rounded-md px-3 py-1.5 text-sm outline-none",
        tone === "critical" ? "text-status-critical" : "text-content-primary",
        "data-[focused]:bg-surface-sunken data-[disabled]:opacity-50",
        className
      )}
      {...props}
    />
  );
}
```

### Edit 28.3: new file `PUI/src/components/Menu.stories.tsx`
```tsx
import type { Meta, StoryObj } from "@storybook/react";

import { Menu, MenuItem } from "./Menu";

const meta: Meta<typeof Menu> = {
  component: Menu,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Menu",
};

export default meta;
type Story = StoryObj<typeof Menu>;

export const Overflow: Story = {
  render: () => (
    <Menu label="Match actions">
      <MenuItem>Copy Battle Log</MenuItem>
      <MenuItem>Show in Finder</MenuItem>
      <MenuItem tone="critical">Delete…</MenuItem>
    </Menu>
  ),
};
```

### Edit 28.4: export
**File:** `PUI/src/index.ts`
old_str:
```
export * from "./components/Label";
```
new_str:
```
export * from "./components/Label";
export * from "./components/Menu";
```

### Test
```bash
cd packages/ui && pnpm vitest run src/components/Menu.test.tsx && pnpm typecheck && pnpm lint
```

### Commit
```bash
git add -A packages/ui && git commit -m "feat(ui): add an overflow Menu primitive"
```

---

## Task 29: Removing Start/Stop

Detection runs whenever the app runs; quitting is the off switch. The initial state is `NoWindow`.

### Edit 29.1: state enum
**File:** `RS/src/overlay_state.rs`
old_str:
```
pub enum OverlayState {
    Stopped,
    PermissionRequired,
```
new_str:
```
pub enum OverlayState {
    PermissionRequired,
```

### Edit 29.2: event enum
**File:** `RS/src/overlay_state.rs`
old_str:
```
pub enum OverlayEvent {
    Started,
    Stopped,
    PermissionDenied,
```
new_str:
```
pub enum OverlayEvent {
    PermissionDenied,
```

### Edit 29.3: transitions
**File:** `RS/src/overlay_state.rs`
old_str:
```
        (_, E::Stopped) => S::Stopped,
        (S::Stopped, E::Started) => S::NoWindow,
        (S::Stopped, _) => S::Stopped,
        (_, E::PermissionDenied) => S::PermissionRequired,
```
new_str:
```
        (_, E::PermissionDenied) => S::PermissionRequired,
```

### Edit 29.4: name
**File:** `RS/src/overlay_state.rs`
old_str:
```
            OverlayState::Stopped => "Stopped",
            OverlayState::PermissionRequired => "PermissionRequired",
```
new_str:
```
            OverlayState::PermissionRequired => "PermissionRequired",
```

### Edit 29.5: tests — drop the Start/Stop cases
**File:** `RS/src/overlay_state.rs`
old_str:
```
    #[test]
    fn starts_into_no_window() {
        assert_eq!(transition(S::Stopped, E::Started), S::NoWindow);
    }

    #[test]
    fn stopped_ignores_everything_but_started() {
        for e in [E::WindowFound, E::ResultsDetected, E::LogSaved, E::PermissionDenied] {
            assert_eq!(transition(S::Stopped, e), S::Stopped);
        }
    }

    #[test]
    fn stop_wins_from_any_state() {
        for s in [S::NoWindow, S::InMatch, UP_LOCATED, S::PermissionRequired] {
            assert_eq!(transition(s, E::Stopped), S::Stopped);
        }
    }

    #[test]
    fn permission_denied_from_any_running_state() {
```
new_str:
```
    #[test]
    fn permission_denied_from_any_state() {
```

### Edit 29.6: tests — drawer visibility
**File:** `RS/src/overlay_state.rs`
old_str:
```
        assert!(!S::Stopped.drawer_visible());
        assert!(!S::NoWindow.drawer_visible());
```
new_str:
```
        assert!(!S::PermissionRequired.drawer_visible());
        assert!(!S::NoWindow.drawer_visible());
```

### Edit 29.7: engine imports
**File:** `RS/src/engine.rs`
old_str:
```
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Receiver;
```
new_str:
```
use std::sync::mpsc::Receiver;
```

### Edit 29.8: pause doc
**File:** `RS/src/engine.rs`
old_str:
```
    /// Stop watching (capture stopped, permission missing) and hide the overlays.
```
new_str:
```
    /// Stop watching (permission missing) and hide the overlays.
```

### Edit 29.9: run signature and loop
**File:** `RS/src/engine.rs`
old_str:
```
pub fn run(
    app: AppHandle,
    running: Arc<AtomicBool>,
    state_cell: Arc<Mutex<OverlayState>>,
```
new_str:
```
pub fn run(
    app: AppHandle,
    state_cell: Arc<Mutex<OverlayState>>,
```

### Edit 29.10: initial state
**File:** `RS/src/engine.rs`
old_str:
```
    let mut ctx = EngineCtx::new(OverlayState::Stopped, std::process::id());
```
new_str:
```
    let mut ctx = EngineCtx::new(OverlayState::NoWindow, std::process::id());
```

### Edit 29.11: loop body
**File:** `RS/src/engine.rs`
old_str:
```
        let mut window_present = false;
        if !running.load(Ordering::Relaxed) {
            ctx.pause(OverlayEvent::Stopped, presenter.as_ref());
        } else {
            ctx.apply(OverlayEvent::Started);
            if screen_access.is_authorized() {
                permission_requested = false;
                window_present = ctx.poll(&game, &game, &probe, &focus, presenter.as_ref());
            } else {
                if !permission_requested {
                    screen_access.request();
                    permission_requested = true;
                }
                ctx.pause(OverlayEvent::PermissionDenied, presenter.as_ref());
            }
        }
```
new_str:
```
        let mut window_present = false;
        if screen_access.is_authorized() {
            permission_requested = false;
            window_present = ctx.poll(&game, &game, &probe, &focus, presenter.as_ref());
        } else {
            if !permission_requested {
                screen_access.request();
                permission_requested = true;
            }
            ctx.pause(OverlayEvent::PermissionDenied, presenter.as_ref());
        }
```

### Edit 29.12: status messages
**File:** `RS/src/engine.rs`
old_str:
```
        OverlayState::Stopped => "Capture stopped",
        OverlayState::PermissionRequired => "Screen Recording permission required",
```
new_str:
```
        OverlayState::PermissionRequired => "Screen Recording permission required",
```

### Edit 29.13: engine test imports
**File:** `RS/src/engine.rs`
old_str:
```
    use std::cell::Cell;

    use super::*;
```
new_str:
```
    use std::cell::Cell;
    use std::sync::atomic::{AtomicBool, Ordering};

    use super::*;
```

### Edit 29.14: engine test — resume after permission instead of restart
**File:** `RS/src/engine.rs`
old_str:
```
    fn restarting_on_the_results_screen_raises_the_shield_again() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = ctx();
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        ctx.pause(OverlayEvent::Stopped, &presenter);
        ctx.apply(OverlayEvent::Started);
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
```
new_str:
```
    fn regaining_permission_on_the_results_screen_raises_the_shield_again() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = ctx();
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        ctx.pause(OverlayEvent::PermissionDenied, &presenter);
        assert_eq!(ctx.state, OverlayState::PermissionRequired);
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
```
(The first poll after permission returns is `PermissionRequired → InMatch`; the tracker was
reset, so the second sees the tab appear afresh.)

### Edit 29.15: commands imports
**File:** `RS/src/commands.rs`
old_str:
```
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex};

use tauri::{AppHandle, Emitter, State};
```
new_str:
```
use std::path::PathBuf;
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex};

use tauri::State;
```

### Edit 29.16: drop the running commands
**File:** `RS/src/commands.rs`
old_str:
```
#[tauri::command]
pub fn get_capture_running(running: State<'_, Arc<AtomicBool>>) -> bool {
    running.load(Ordering::Relaxed)
}

/// Broadcast so every window's Start/Stop control (main window and drawer) stays in sync.
pub const CAPTURE_RUNNING_EVENT: &str = "capture://running";

#[tauri::command]
pub fn set_capture_running(running: bool, flag: State<'_, Arc<AtomicBool>>, app: AppHandle) {
    flag.store(running, Ordering::Relaxed);
    // The flag changed regardless; an error here would make the caller roll back its label.
    if let Err(e) = app.emit(CAPTURE_RUNNING_EVENT, running) {
        tracing::warn!("failed to emit capture running: {e}");
    }
}

#[tauri::command]
pub fn get_capture_state(state: State<'_, Arc<Mutex<OverlayState>>>) -> String {
    match state.lock() {
        Ok(s) => s.name().to_string(),
        Err(_) => OverlayState::Stopped.name().to_string(),
    }
}
```
new_str:
```
#[tauri::command]
pub fn get_capture_state(state: State<'_, Arc<Mutex<OverlayState>>>) -> String {
    match state.lock() {
        Ok(s) => s.name().to_string(),
        Err(_) => OverlayState::NoWindow.name().to_string(),
    }
}
```

### Edit 29.17: lib.rs handlers
**File:** `RS/src/lib.rs`
old_str:
```
            commands::read_log,
            commands::get_capture_running,
            commands::set_capture_running,
            commands::get_capture_state,
```
new_str:
```
            commands::read_log,
            commands::get_capture_state,
```

### Edit 29.18: lib.rs imports
**File:** `RS/src/lib.rs`
old_str:
```
    use std::path::PathBuf;
    use std::sync::atomic::AtomicBool;
    use std::sync::{mpsc, Arc, Mutex};
```
new_str:
```
    use std::path::PathBuf;
    use std::sync::{mpsc, Arc, Mutex};
```

### Edit 29.19: lib.rs setup
**File:** `RS/src/lib.rs`
old_str:
```
            let running = Arc::new(AtomicBool::new(true));
            app.manage(running.clone());
            let state_cell = Arc::new(Mutex::new(OverlayState::Stopped));
```
new_str:
```
            let state_cell = Arc::new(Mutex::new(OverlayState::NoWindow));
```

### Edit 29.20: lib.rs engine spawn
**File:** `RS/src/lib.rs`
old_str:
```
            std::thread::spawn(move || engine::run(handle, running, state_cell, presenter, inbox));
```
new_str:
```
            std::thread::spawn(move || engine::run(handle, state_cell, presenter, inbox));
```

### Edit 29.21: UI bindings
**File:** `UI/src/lib/tauri.ts`
old_str:
```
export const CAPTURE_RUNNING_EVENT = "capture://running";
export const OVERLAY_STATE_EVENT = "overlay://state";
```
new_str:
```
export const OVERLAY_STATE_EVENT = "overlay://state";
```

### Edit 29.22: UI bindings
**File:** `UI/src/lib/tauri.ts`
old_str:
```
export const getCaptureRunning = () => invoke<boolean>("get_capture_running");
export const setCaptureRunning = (running: boolean) => invoke<void>("set_capture_running", { running });
```
new_str:
```
```

### Edit 29.23: replace `UI/src/App.tsx` entirely (until the Hub replaces it in Task 46)
```tsx
import { LogsBrowser } from "./components/LogsBrowser";
import { PasteBox } from "./components/PasteBox";
import { SettingsForm } from "./components/SettingsForm";
import { StatusPanel } from "./components/StatusPanel";

export function App() {
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <header>
        <h1 className="text-lg font-semibold text-content-primary">Battle Log Capture</h1>
      </header>

      <PasteBox />

      <StatusPanel />

      <LogsBrowser />

      <SettingsForm />
    </main>
  );
}
```

### Edit 29.24: status labels
**File:** `UI/src/lib/capture-status.ts`
old_str:
```
  Saved: { label: "Battle log saved", tone: "positive" },
  Stopped: { label: "Stopped", tone: "secondary" },
};
```
new_str:
```
  Saved: { label: "Battle log saved", tone: "positive" },
};
```

### Edit 29.25: status label test
**File:** `UI/src/lib/capture-status.test.ts`
old_str:
```
  it("maps stopped and waiting states", () => {
    expect(labelForState("Stopped")).toEqual({ label: "Stopped", tone: "secondary" });
    expect(labelForState("NoWindow").label).toBe("Waiting for the game");
```
new_str:
```
  it("maps waiting states", () => {
    expect(labelForState("NoWindow").label).toBe("Waiting for the game");
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet
cd ../ui && pnpm test && pnpm typecheck && pnpm lint
grep -rn "Stopped\|capture_running\|CAPTURE_RUNNING" ../src-tauri/src src
# Expected: tests pass; grep finds nothing
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "refactor(capture): remove start/stop; detection runs while the app runs"
```

---

## Task 30: Adding `SaveUndone` and a prompt-gated shield

### Edit 30.1: tests first
**File:** `RS/src/overlay_state.rs`
old_str:
```
    #[test]
    fn results_gone_returns_to_the_match() {
```
new_str:
```
    #[test]
    fn undoing_a_save_raises_the_shield_again() {
        let saved = transition(UP_LOCATED, E::LogSaved);
        assert_eq!(transition(saved, E::SaveUndone), UP_LOCATED);
        assert_eq!(transition(UP_LOCATED, E::SaveUndone), UP_LOCATED);
        assert_eq!(transition(S::InMatch, E::SaveUndone), S::InMatch);
    }

    #[test]
    fn prompts_off_hides_the_shield() {
        assert_eq!(UP_LOCATED.shield_rect(true), Some(RECT));
        assert_eq!(UP_LOCATED.shield_rect(false), None);
    }

    #[test]
    fn results_gone_returns_to_the_match() {
```

### Edit 30.2: existing test call sites
**File:** `RS/src/overlay_state.rs`
old_str:
```
        assert_eq!(UP.shield_rect(), None);
        assert_eq!(UP_LOCATED.shield_rect(), Some(RECT));
        let saved = transition(UP_LOCATED, E::LogSaved);
        assert!(saved.drawer_visible());
        assert_eq!(saved.shield_rect(), None);
        assert_eq!(transition(UP_LOCATED, E::Dismissed).shield_rect(), None);
```
new_str:
```
        assert_eq!(UP.shield_rect(true), None);
        assert_eq!(UP_LOCATED.shield_rect(true), Some(RECT));
        let saved = transition(UP_LOCATED, E::LogSaved);
        assert!(saved.drawer_visible());
        assert_eq!(saved.shield_rect(true), None);
        assert_eq!(transition(UP_LOCATED, E::Dismissed).shield_rect(true), None);
```

### Edit 30.3: event
**File:** `RS/src/overlay_state.rs`
old_str:
```
    LogSaved,
    Dismissed,
}
```
new_str:
```
    LogSaved,
    /// The auto-saved log was undone (moved to the Trash).
    SaveUndone,
    Dismissed,
}
```

### Edit 30.4: transition
**File:** `RS/src/overlay_state.rs`
old_str:
```
        (S::Results { shield: ShieldStatus::Up, continue_rect }, E::Dismissed) => {
```
new_str:
```
        (S::Results { shield: ShieldStatus::Saved, continue_rect }, E::SaveUndone) => {
            S::Results { shield: ShieldStatus::Up, continue_rect }
        }
        (S::Results { shield: ShieldStatus::Up, continue_rect }, E::Dismissed) => {
```

### Edit 30.5: gated shield rect
**File:** `RS/src/overlay_state.rs`
old_str:
```
    /// The window-local shield rect, or `None` when the shield is hidden.
    pub fn shield_rect(&self) -> Option<ScreenRect> {
        match self {
            OverlayState::Results { shield: ShieldStatus::Up, continue_rect: Some(rect) } => Some(*rect),
```
new_str:
```
    /// The window-local shield rect, or `None` when the shield is hidden or prompts are off.
    pub fn shield_rect(&self, prompts: bool) -> Option<ScreenRect> {
        match self {
            OverlayState::Results { shield: ShieldStatus::Up, continue_rect: Some(rect) } if prompts => Some(*rect),
```

### Edit 30.6: engine call site (Task 32 replaces `true` with the setting)
**File:** `RS/src/engine.rs`
old_str:
```
        let shield = window.zip(self.state.shield_rect()).map(|(w, r)| (w.clone(), r));
```
new_str:
```
        let shield = window.zip(self.state.shield_rect(true)).map(|(w, r)| (w.clone(), r));
```

### Edit 30.7: engine test call sites
**File:** `RS/src/engine.rs` — replace both occurrences of `ctx.state.shield_rect().is_some()`
with `ctx.state.shield_rect(true).is_some()` (in `open_battle_log_drawer_keeps_the_shield_up`
and `another_active_app_hides_the_overlays_but_detection_continues`).

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): add SaveUndone and gate the shield on prompts"
```


---

## Task 31: Adding prompt and clipboard settings

Settings become shared state (`Arc<RwLock<Settings>>`) so the engine, tray, and every window read
one value; `apply_settings` is the single write path and broadcasts `settings://changed`. The
log store reads the output dir per save, so picking a new folder takes effect without a restart.

### Edit 31.1: replace `RS/src/settings.rs` entirely
```rust
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, RwLock};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default = "default_player_name")]
    pub player_name: String,
    #[serde(default = "default_output_dir")]
    pub output_dir: String,
    /// Auto-open the drawer and raise the Continue shield on the results screen.
    #[serde(default = "default_true")]
    pub prompt_after_match: bool,
    /// Save a battle log copied to the clipboard while the results screen is up.
    #[serde(default)]
    pub clipboard_autosave: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            player_name: default_player_name(),
            output_dir: default_output_dir(),
            prompt_after_match: true,
            clipboard_autosave: false,
        }
    }
}

/// Settings shared by commands, the engine, and the tray.
pub type SharedSettings = Arc<RwLock<Settings>>;

/// A snapshot. A poisoned lock still holds the last written value.
pub fn current(shared: &SharedSettings) -> Settings {
    match shared.read() {
        Ok(s) => s.clone(),
        Err(poisoned) => poisoned.into_inner().clone(),
    }
}

pub fn replace(shared: &SharedSettings, next: Settings) {
    let mut guard = match shared.write() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };
    *guard = next;
}

fn default_player_name() -> String {
    "cdierkens".to_string()
}

fn default_output_dir() -> String {
    base_dir().to_string_lossy().to_string()
}

fn default_true() -> bool {
    true
}

pub fn settings_path() -> PathBuf {
    base_dir().join("settings.json")
}

pub fn load() -> Settings {
    fs::read_to_string(settings_path())
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save(settings: &Settings) -> Result<(), String> {
    let path = settings_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())
}

pub fn base_dir() -> PathBuf {
    home_dir().join(".ptcgl-battle-logs")
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_settings_files_load_with_the_new_defaults() {
        let s: Settings = serde_json::from_str(r#"{"player_name":"ash","output_dir":"/logs"}"#).unwrap();
        assert_eq!(s.player_name, "ash");
        assert_eq!(s.output_dir, "/logs");
        assert!(s.prompt_after_match);
        assert!(!s.clipboard_autosave);
    }

    #[test]
    fn toggles_round_trip() {
        let s = Settings { prompt_after_match: false, clipboard_autosave: true, ..Settings::default() };
        let back: Settings = serde_json::from_str(&serde_json::to_string(&s).unwrap()).unwrap();
        assert_eq!(back, s);
    }

    #[test]
    fn replace_then_current() {
        let shared: SharedSettings = Arc::new(RwLock::new(Settings::default()));
        replace(&shared, Settings { clipboard_autosave: true, ..Settings::default() });
        assert!(current(&shared).clipboard_autosave);
    }
}
```

### Edit 31.2: commands imports
**File:** `RS/src/commands.rs`
old_str:
```
use tauri::State;

use crate::logs::{self, LogSummary};
use crate::overlay_state::{OverlayEvent, OverlayState};
use crate::ports::OverlayPresenter;
use crate::settings::{self, Settings};
```
new_str:
```
use tauri::{AppHandle, Emitter, Manager, State};

use crate::logs::{self, LogSummary};
use crate::overlay_state::{OverlayEvent, OverlayState};
use crate::ports::OverlayPresenter;
use crate::settings::{self, Settings, SharedSettings};
```

### Edit 31.3: settings commands and the shared write path
**File:** `RS/src/commands.rs`
old_str:
```
#[tauri::command]
pub fn get_settings() -> Settings {
    settings::load()
}

#[tauri::command]
pub fn save_settings(s: Settings) -> Result<(), String> {
    settings::save(&s)
}

#[tauri::command]
pub fn list_logs() -> Result<Vec<LogSummary>, String> {
    logs::list_logs(&PathBuf::from(&settings::load().output_dir))
}

#[tauri::command]
pub fn read_log(file_name: String) -> Result<String, String> {
    logs::read_log(&PathBuf::from(&settings::load().output_dir), &file_name)
}
```
new_str:
```
/// Broadcast so every window and the tray reflect the latest settings.
pub const SETTINGS_CHANGED_EVENT: &str = "settings://changed";

#[tauri::command]
pub fn get_settings(settings: State<'_, SharedSettings>) -> Settings {
    settings::current(&settings)
}

#[tauri::command]
pub fn save_settings(s: Settings, app: AppHandle) -> Result<(), String> {
    apply_settings(&app, s)
}

/// The one write path for settings (Settings tab, setup flow, tray): persist, share, broadcast.
pub fn apply_settings(app: &AppHandle, next: Settings) -> Result<(), String> {
    settings::save(&next)?;
    settings::replace(&app.state::<SharedSettings>(), next.clone());
    if let Err(e) = app.emit(SETTINGS_CHANGED_EVENT, &next) {
        tracing::warn!("failed to emit settings changed: {e}");
    }
    Ok(())
}

fn output_dir(settings: &SharedSettings) -> PathBuf {
    PathBuf::from(settings::current(settings).output_dir)
}

#[tauri::command]
pub fn list_logs(settings: State<'_, SharedSettings>) -> Result<Vec<LogSummary>, String> {
    logs::list_logs(&output_dir(&settings))
}

#[tauri::command]
pub fn read_log(file_name: String, settings: State<'_, SharedSettings>) -> Result<String, String> {
    logs::read_log(&output_dir(&settings), &file_name)
}
```

### Edit 31.4: replace `RS/src/platform/store.rs` entirely
```rust
use std::fs;
use std::path::PathBuf;

use crate::logname::log_file_name;
use crate::ports::LogStore;
use crate::settings::{self, SharedSettings};

/// Saves battle-log text to a timestamped `.txt` file in the configured output directory,
/// read per save so a newly picked folder applies immediately.
pub struct FsLogStore {
    settings: SharedSettings,
}

impl FsLogStore {
    pub fn new(settings: SharedSettings) -> Self {
        Self { settings }
    }
}

impl LogStore for FsLogStore {
    fn save(&self, text: &str) -> Result<String, String> {
        let dir = PathBuf::from(settings::current(&self.settings).output_dir);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0);
        let path = dir.join(log_file_name(nanos));
        fs::write(&path, text).map_err(|e| e.to_string())?;
        Ok(path.to_string_lossy().to_string())
    }
}
```

### Edit 31.5: lib.rs imports
**File:** `RS/src/lib.rs`
old_str:
```
    use std::path::PathBuf;
    use std::sync::{mpsc, Arc, Mutex};
```
new_str:
```
    use std::sync::{mpsc, Arc, Mutex, RwLock};
```

### Edit 31.6: lib.rs imports
**File:** `RS/src/lib.rs`
old_str:
```
    use crate::ports::{OverlayPresenter, ScreenCaptureAccess};
```
new_str:
```
    use crate::ports::{OverlayPresenter, ScreenCaptureAccess};
    use crate::settings::SharedSettings;
```

### Edit 31.7: lib.rs shared settings and sink
**File:** `RS/src/lib.rs`
old_str:
```
            let output_dir = PathBuf::from(settings::load().output_dir);
            let sink: Arc<dyn LogSink> = Arc::new(StoreLogSink::new(FsLogStore::new(output_dir)));
```
new_str:
```
            let shared: SharedSettings = Arc::new(RwLock::new(settings::load()));
            app.manage(shared.clone());
            let sink: Arc<dyn LogSink> = Arc::new(StoreLogSink::new(FsLogStore::new(shared.clone())));
```

### Edit 31.8: UI types and event
**File:** `UI/src/lib/tauri.ts`
old_str:
```
export interface Settings {
  output_dir: string;
  player_name: string;
}
```
new_str:
```
export interface Settings {
  clipboard_autosave: boolean;
  output_dir: string;
  player_name: string;
  prompt_after_match: boolean;
}
```

### Edit 31.9
**File:** `UI/src/lib/tauri.ts`
old_str:
```
export const OVERLAY_STATE_EVENT = "overlay://state";
```
new_str:
```
export const OVERLAY_STATE_EVENT = "overlay://state";
export const SETTINGS_CHANGED_EVENT = "settings://changed";
```

### Edit 31.10: new file `UI/src/lib/use-settings.ts`
```ts
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";

import { getSettings, type Settings, SETTINGS_CHANGED_EVENT } from "./tauri";

/** Live settings: loaded once, then kept in sync with `settings://changed` (any window or the tray). */
export function useSettings(): { error: null | string; settings: null | Settings } {
  const [settings, setSettings] = useState<null | Settings>(null);
  const [error, setError] = useState<null | string>(null);

  useEffect(() => {
    getSettings()
      // An event may already have delivered newer settings.
      .then((initial) => setSettings((current) => current ?? initial))
      .catch((err: unknown) => setError(String(err)));
    const unlisten = listen<Settings>(SETTINGS_CHANGED_EVENT, (event) => setSettings(event.payload));
    unlisten.catch((err: unknown) => setError(String(err)));
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  return { error, settings };
}
```

### Edit 31.11: replace `UI/src/components/SettingsForm.tsx` entirely
Saving must not reset toggles the form doesn't show (Task 43 replaces this form).
```tsx
import { Button, Callout, Field, Input, Panel } from "@pokedojo/ui";
import { useEffect, useState } from "react";

import { saveSettings } from "../lib/tauri";
import { useSettings } from "../lib/use-settings";

export function SettingsForm() {
  const { error: loadError, settings } = useSettings();
  const [playerName, setPlayerName] = useState("");
  const [outputDir, setOutputDir] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<null | string>(null);
  const [error, setError] = useState<null | string>(null);

  useEffect(() => {
    if (settings === null || loaded) return;
    setPlayerName(settings.player_name);
    setOutputDir(settings.output_dir);
    setLoaded(true);
  }, [loaded, settings]);

  const save = () => {
    if (settings === null) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    void saveSettings({ ...settings, output_dir: outputDir, player_name: playerName })
      .then(() => setMessage("Settings saved."))
      .catch((err: unknown) => setError(String(err)))
      .finally(() => setSaving(false));
  };

  const shownError = error ?? loadError;
  return (
    <Panel className="space-y-3 p-4">
      <h2 className="text-sm font-semibold text-content-secondary">Settings</h2>
      {shownError !== null ? <Callout variant="critical">{shownError}</Callout> : null}
      {message !== null ? <Callout variant="positive">{message}</Callout> : null}
      <Field htmlFor="player-name" label="Player name">
        <Input id="player-name" onChange={(e) => setPlayerName(e.target.value)} value={playerName} />
      </Field>
      <Field htmlFor="output-dir" label="Output directory">
        <Input id="output-dir" onChange={(e) => setOutputDir(e.target.value)} value={outputDir} />
      </Field>
      <Button disabled={settings === null} isLoading={saving} onClick={save}>
        Save settings
      </Button>
    </Panel>
  );
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet settings && cargo build --quiet
cd ../ui && pnpm test && pnpm typecheck && pnpm lint
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): add prompt and clipboard settings shared across windows"
```

---

## Task 32: Gating auto-open and the shield on `prompt_after_match`

### Edit 32.1: engine tests first
**File:** `RS/src/engine.rs`
old_str:
```
    #[test]
    fn results_gone_hides_the_shield() {
```
new_str:
```
    #[test]
    fn prompts_off_skip_the_shield_and_the_continue_lookup() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = ctx();
        ctx.set_prompts(false);
        for _ in 0..3 {
            poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        }
        assert_eq!(ctx.state.name(), "Results");
        assert_eq!(presenter.calls(), vec!["show_drawer"]);
        assert_eq!(probe.continue_calls.get(), 0);
    }

    #[test]
    fn turning_prompts_off_lowers_a_raised_shield() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = ctx();
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        ctx.set_prompts(false);
        poll(&mut ctx, &probe, &active(GAME_PID), &presenter);
        assert_eq!(presenter.calls()[2..], ["hide_shield"]);
    }

    #[test]
    fn results_gone_hides_the_shield() {
```

### Edit 32.2: ctx field
**File:** `RS/src/engine.rs`
old_str:
```
    own_pid: u32,
    polls: u32,
    overlay_error: Option<String>,
```
new_str:
```
    own_pid: u32,
    polls: u32,
    /// `prompt_after_match`: the shield (and its Continue lookup) only run when on.
    prompts: bool,
    overlay_error: Option<String>,
```

### Edit 32.3: ctx init
**File:** `RS/src/engine.rs`
old_str:
```
            own_pid,
            polls: 0,
            overlay_error: None,
```
new_str:
```
            own_pid,
            polls: 0,
            prompts: true,
            overlay_error: None,
```

### Edit 32.4: setter
**File:** `RS/src/engine.rs`
old_str:
```
    pub fn apply(&mut self, event: OverlayEvent) {
```
new_str:
```
    pub fn set_prompts(&mut self, on: bool) {
        self.prompts = on;
    }

    pub fn apply(&mut self, event: OverlayEvent) {
```

### Edit 32.5: Continue lookup gated
**File:** `RS/src/engine.rs`
old_str:
```
    fn needs_continue(&self) -> bool {
        matches!(self.state, OverlayState::Results { shield: ShieldStatus::Up, continue_rect: None })
```
new_str:
```
    fn needs_continue(&self) -> bool {
        self.prompts && matches!(self.state, OverlayState::Results { shield: ShieldStatus::Up, continue_rect: None })
```

### Edit 32.6: shield gated
**File:** `RS/src/engine.rs`
old_str:
```
        let shield = window.zip(self.state.shield_rect(true)).map(|(w, r)| (w.clone(), r));
```
new_str:
```
        let shield = window.zip(self.state.shield_rect(self.prompts)).map(|(w, r)| (w.clone(), r));
```

### Edit 32.7: engine imports
**File:** `RS/src/engine.rs`
old_str:
```
use crate::ports::{FrameCapturer, OverlayPresenter, ScreenCaptureAccess, WindowInfo, WindowProvider};
```
new_str:
```
use crate::ports::{FrameCapturer, OverlayPresenter, ScreenCaptureAccess, WindowInfo, WindowProvider};
use crate::settings::{self, SharedSettings};
```

### Edit 32.8: run reads settings each poll
**File:** `RS/src/engine.rs`
old_str:
```
    state_cell: Arc<Mutex<OverlayState>>,
    presenter: Arc<dyn OverlayPresenter>,
    inbox: Receiver<OverlayEvent>,
) {
```
new_str:
```
    state_cell: Arc<Mutex<OverlayState>>,
    presenter: Arc<dyn OverlayPresenter>,
    inbox: Receiver<OverlayEvent>,
    settings: SharedSettings,
) {
```

### Edit 32.9
**File:** `RS/src/engine.rs`
old_str:
```
        while let Ok(event) = inbox.try_recv() {
            ctx.apply(event);
        }
```
new_str:
```
        while let Ok(event) = inbox.try_recv() {
            ctx.apply(event);
        }
        ctx.set_prompts(settings::current(&settings).prompt_after_match);
```

### Edit 32.10: lib.rs passes settings
**File:** `RS/src/lib.rs`
old_str:
```
            std::thread::spawn(move || engine::run(handle, state_cell, presenter, inbox));
```
new_str:
```
            std::thread::spawn(move || engine::run(handle, state_cell, presenter, inbox, shared));
```

### Edit 32.11: drawer reducer tests
**File:** `UI/src/lib/capture-drawer.test.ts` — append `, true` as the 4th argument to every
existing `nextDrawerOpen(...)` call, then add before the final `});`:
```ts
  it("does not auto-open when prompts are off", () => {
    expect(nextDrawerOpen("InMatch", "Results", false, false)).toBe(false);
    expect(nextDrawerOpen("InMatch", "Results", true, false)).toBe(true);
  });
```

### Edit 32.12: drawer reducer
**File:** `UI/src/lib/capture-drawer.ts`
old_str:
```
 * results screen; otherwise the player's choice stands.
 */
export function nextDrawerOpen(previousState: null | string, nextState: string, open: boolean): boolean {
  if (nextState === previousState) return open;
  if (nextState === "Results") return true;
```
new_str:
```
 * results screen; otherwise the player's choice stands. With `prompts` off it never auto-opens.
 */
export function nextDrawerOpen(previousState: null | string, nextState: string, open: boolean, prompts: boolean): boolean {
  if (nextState === previousState) return open;
  if (nextState === "Results") return prompts || open;
```

### Edit 32.13: drawer passes the setting
**File:** `UI/src/overlay/CaptureDrawer.tsx`
old_str:
```
import { useOverlayState } from "../lib/use-overlay-state";
```
new_str:
```
import { useOverlayState } from "../lib/use-overlay-state";
import { useSettings } from "../lib/use-settings";
```

### Edit 32.14
**File:** `UI/src/overlay/CaptureDrawer.tsx`
old_str:
```
  const { error: bridgeError, state } = useOverlayState();
```
new_str:
```
  const { error: bridgeError, state } = useOverlayState();
  const prompts = useSettings().settings?.prompt_after_match ?? true;
```

### Edit 32.15
**File:** `UI/src/overlay/CaptureDrawer.tsx`
old_str:
```
    setOpen((current) => nextDrawerOpen(previous, state, current));
  }, [state]);
```
new_str:
```
    setOpen((current) => nextDrawerOpen(previous, state, current, prompts));
  }, [prompts, state]);
```
(A `prompts` change re-runs with `previous === state`, which keeps `open` as is.)

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet
cd ../ui && pnpm test && pnpm typecheck && pnpm lint
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): gate auto-open and the shield on the prompt setting"
```

---

## Task 33: Hiding overlays while the game window moves

### Edit 33.1: test first
**File:** `RS/src/engine.rs`
old_str:
```
    #[test]
    fn clicking_into_our_overlay_keeps_it_visible() {
```
new_str:
```
    #[test]
    fn moving_the_game_window_hides_the_overlays_until_it_settles() {
        let presenter = RecordingPresenter::default();
        let probe = ScriptedProbe::default();
        let focus = active(GAME_PID);
        let moved = WindowInfo { x: 40, ..game() };
        let mut ctx = ctx();
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &focus, &presenter);
        ctx.poll(&FixedWindow(Some(moved.clone())), &BlankFrames, &probe, &focus, &presenter);
        assert_eq!(ctx.state, OverlayState::InMatch);
        ctx.poll(&FixedWindow(Some(moved)), &BlankFrames, &probe, &focus, &presenter);
        assert_eq!(presenter.calls(), vec!["show_drawer", "hide_drawer", "show_drawer"]);
    }

    #[test]
    fn clicking_into_our_overlay_keeps_it_visible() {
```

### Edit 33.2: ctx field
**File:** `RS/src/engine.rs`
old_str:
```
    focus: FocusTracker,
    own_pid: u32,
```
new_str:
```
    focus: FocusTracker,
    /// Game window bounds at the previous poll; a change means it is being dragged or resized.
    last_bounds: Option<(i32, i32, u32, u32)>,
    own_pid: u32,
```

### Edit 33.3: ctx init
**File:** `RS/src/engine.rs`
old_str:
```
            focus: FocusTracker::new(),
            own_pid,
```
new_str:
```
            focus: FocusTracker::new(),
            last_bounds: None,
            own_pid,
```

### Edit 33.4: poll
**File:** `RS/src/engine.rs`
old_str:
```
            self.apply(OverlayEvent::WindowLost);
            self.tracker.reset();
            self.render(None, presenter);
            return false;
        };
        self.apply(OverlayEvent::WindowFound);
        // Detection keeps running while another app is active; only rendering is gated.
        let visible = self.focus.observe(focus.active_pid(), window.pid, self.own_pid);
```
new_str:
```
            self.apply(OverlayEvent::WindowLost);
            self.tracker.reset();
            self.last_bounds = None;
            self.render(None, presenter);
            return false;
        };
        self.apply(OverlayEvent::WindowFound);
        // Detection keeps running while another app is active; only rendering is gated.
        let focused = self.focus.observe(focus.active_pid(), window.pid, self.own_pid);
        // Hide instead of chasing a dragged or resized window; show on the first stable poll.
        let bounds = (window.x, window.y, window.width, window.height);
        let settled = self.last_bounds.is_none_or(|last| last == bounds);
        self.last_bounds = Some(bounds);
        let visible = focused && settled;
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet engine
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): hide overlays while the game window is moving"
```

---

## Task 34: Adding the `ClipboardProbe` port and `ClipboardWatch`

### Edit 34.1: new file `RS/src/clipboard.rs`
```rust
//! Opt-in clipboard auto-save: the probe port and a pure change watcher.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ClipboardError {
    #[error("clipboard unavailable: {0}")]
    Unavailable(String),
    #[error("clipboard access is denied in System Settings → Privacy & Security")]
    Denied,
}

/// The OS's per-app clipboard permission (macOS 15.4+ `NSPasteboard.accessBehavior`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ClipboardAccess {
    /// Never prompted yet; the first programmatic read shows the system alert.
    Default,
    /// The system alerts on every programmatic read.
    Ask,
    Allowed,
    Denied,
}

pub trait ClipboardProbe {
    /// Cheap change counter; reading it never shows a privacy alert.
    fn change_count(&self) -> u64;
    fn access(&self) -> ClipboardAccess;
    /// `Ok(None)` when the content is concealed/transient (password managers) or not text.
    fn read_text(&self) -> Result<Option<String>, ClipboardError>;
}

/// Armed with a baseline count on entering the results screen; reports each later change once,
/// so a log already on the clipboard before the results screen is never picked up.
#[derive(Debug, Default)]
pub struct ClipboardWatch {
    baseline: Option<u64>,
}

impl ClipboardWatch {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn arm(&mut self, count: u64) {
        self.baseline = Some(count);
    }

    pub fn disarm(&mut self) {
        self.baseline = None;
    }

    pub fn is_armed(&self) -> bool {
        self.baseline.is_some()
    }

    /// True once per change since arming; the new count becomes the baseline.
    pub fn changed(&mut self, count: u64) -> bool {
        match self.baseline {
            Some(baseline) if baseline != count => {
                self.baseline = Some(count);
                true
            }
            _ => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unarmed_never_reports() {
        let mut w = ClipboardWatch::new();
        assert!(!w.changed(1));
        assert!(!w.is_armed());
    }

    #[test]
    fn reports_each_change_after_arming_once() {
        let mut w = ClipboardWatch::new();
        w.arm(5);
        assert!(!w.changed(5));
        assert!(w.changed(6));
        assert!(!w.changed(6));
        assert!(w.changed(7));
    }

    #[test]
    fn rearming_moves_the_baseline() {
        let mut w = ClipboardWatch::new();
        w.arm(5);
        w.arm(9);
        assert!(!w.changed(9));
    }

    #[test]
    fn disarm_stops_reporting() {
        let mut w = ClipboardWatch::new();
        w.arm(5);
        w.disarm();
        assert!(!w.changed(6));
    }

    #[test]
    fn access_serializes_for_the_ui() {
        assert_eq!(serde_json::to_value(ClipboardAccess::Denied).unwrap(), serde_json::json!("denied"));
    }
}
```

### Edit 34.2: module
**File:** `RS/src/lib.rs`
old_str:
```
pub mod buttons;
pub mod commands;
```
new_str:
```
pub mod buttons;
pub mod clipboard;
pub mod commands;
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet clipboard
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): add the clipboard probe port and change watcher"
```

---

## Task 35: Implementing the macOS clipboard probe

### Edit 35.1: AppKit feature
**File:** `RS/Cargo.toml`
old_str:
```
features = ["std", "NSResponder", "NSWindow", "NSWorkspace"] }
```
new_str:
```
features = ["std", "NSPasteboard", "NSResponder", "NSWindow", "NSWorkspace"] }
```

### Edit 35.2: new file `RS/src/platform/clipboard.rs`
```rust
//! The general pasteboard, via AppKit.

use crate::clipboard::{ClipboardAccess, ClipboardError, ClipboardProbe};

pub struct SystemClipboard;

/// Password managers mark secrets with these (nspasteboard.org); never read them.
#[cfg(target_os = "macos")]
const SKIPPED_TYPES: [&str; 2] = ["org.nspasteboard.ConcealedType", "org.nspasteboard.TransientType"];

#[cfg(target_os = "macos")]
impl ClipboardProbe for SystemClipboard {
    fn change_count(&self) -> u64 {
        objc2_app_kit::NSPasteboard::generalPasteboard().changeCount() as u64
    }

    fn access(&self) -> ClipboardAccess {
        use objc2::runtime::NSObjectProtocol;
        use objc2::sel;
        use objc2_app_kit::{NSPasteboard, NSPasteboardAccessBehavior};

        let pasteboard = NSPasteboard::generalPasteboard();
        // `accessBehavior` is macOS 15.4+; older systems never alert.
        if !pasteboard.respondsToSelector(sel!(accessBehavior)) {
            return ClipboardAccess::Allowed;
        }
        match pasteboard.accessBehavior() {
            NSPasteboardAccessBehavior::Ask => ClipboardAccess::Ask,
            NSPasteboardAccessBehavior::AlwaysAllow => ClipboardAccess::Allowed,
            NSPasteboardAccessBehavior::AlwaysDeny => ClipboardAccess::Denied,
            _ => ClipboardAccess::Default,
        }
    }

    fn read_text(&self) -> Result<Option<String>, ClipboardError> {
        use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};

        if self.access() == ClipboardAccess::Denied {
            return Err(ClipboardError::Denied);
        }
        let pasteboard = NSPasteboard::generalPasteboard();
        let concealed = pasteboard
            .types()
            .is_some_and(|types| types.iter().any(|t| SKIPPED_TYPES.contains(&t.to_string().as_str())));
        if concealed {
            return Ok(None);
        }
        // SAFETY: an immutable AppKit constant.
        let string_type = unsafe { NSPasteboardTypeString };
        Ok(pasteboard.stringForType(string_type).map(|s| s.to_string()))
    }
}

#[cfg(not(target_os = "macos"))]
impl ClipboardProbe for SystemClipboard {
    fn change_count(&self) -> u64 {
        0
    }

    fn access(&self) -> ClipboardAccess {
        ClipboardAccess::Allowed
    }

    fn read_text(&self) -> Result<Option<String>, ClipboardError> {
        Ok(None)
    }
}
```

### Edit 35.3: module
**File:** `RS/src/platform/mod.rs`
old_str:
```
pub mod focus;
```
new_str:
```
pub mod clipboard;
pub mod focus;
```

### Edit 35.4: access commands
**File:** `RS/src/commands.rs`
old_str:
```
#[tauri::command]
pub fn dismiss_shield(
```
new_str:
```
#[tauri::command]
pub fn get_clipboard_access() -> ClipboardAccess {
    SystemClipboard.access()
}

/// Reads once, discarding the text, so macOS shows its paste alert now — while the player is
/// turning the setting on — instead of mid-match. Async: off the main thread while it waits.
#[tauri::command]
pub async fn request_clipboard_access() -> ClipboardAccess {
    let _ = SystemClipboard.read_text();
    SystemClipboard.access()
}

#[tauri::command]
pub fn dismiss_shield(
```

### Edit 35.5: imports
**File:** `RS/src/commands.rs`
old_str:
```
use crate::logs::{self, LogSummary};
```
new_str:
```
use crate::clipboard::{ClipboardAccess, ClipboardProbe};
use crate::logs::{self, LogSummary};
use crate::platform::clipboard::SystemClipboard;
```

### Edit 35.6: handlers
**File:** `RS/src/lib.rs`
old_str:
```
            commands::dismiss_shield,
```
new_str:
```
            commands::dismiss_shield,
            commands::get_clipboard_access,
            commands::request_clipboard_access,
```

### Edit 35.7: UI bindings
**File:** `UI/src/lib/tauri.ts`
old_str:
```
export const dismissShield = () => invoke<void>("dismiss_shield");
```
new_str:
```
export type ClipboardAccess = "allowed" | "ask" | "default" | "denied";

export const dismissShield = () => invoke<void>("dismiss_shield");
export const getClipboardAccess = () => invoke<ClipboardAccess>("get_clipboard_access");
export const requestClipboardAccess = () => invoke<ClipboardAccess>("request_clipboard_access");
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo build --quiet && cargo test --quiet
cd ../ui && pnpm typecheck && pnpm lint
```
Manual (dev build, macOS 15.4+): in the devtools console of the main window run
`await window.__TAURI_INTERNALS__.invoke("get_clipboard_access")` → `"default"` on a fresh
install and **no** alert; then `invoke("request_clipboard_access")` → the system paste alert
appears once. Record the observed alert behaviour (and whether the read blocked until answered)
in the "After Task 40" notes. If `changeCount` itself alerts, stop and revisit the design.

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): read the macOS clipboard, skipping concealed content"
```

## Task 36: Auto-saving a battle log copied on the results screen

`EngineCtx::autosave` runs once per loop after `poll`. It never reads the clipboard unless the
setting is on, the screen is `Results { Up | Dismissed }`, the game is focused, the change
count moved since the results screen appeared, and access isn't denied.

### Edit 36.1: engine tests first
**File:** `RS/src/engine.rs`
old_str:
```
    fn results_screen() -> ScriptedProbe {
```
new_str:
```
    use std::cell::RefCell;

    use crate::clipboard::{ClipboardAccess, ClipboardError, ClipboardProbe};
    use crate::ports::LogStore;
    use crate::sink::StoreLogSink;

    const COPIED_LOG: &str =
        "Setup\ncdierkens drew 7 cards for the opening hand.\n- 7 drawn cards.\n\ncdierkens's Turn\ncdierkens drew a card.\n";

    struct FakeClipboard {
        count: Cell<u64>,
        contents: RefCell<Result<Option<String>, ClipboardError>>,
        access: Cell<ClipboardAccess>,
        reads: Cell<u32>,
    }

    impl FakeClipboard {
        /// Already holds a battle log, as if copied during an earlier match.
        fn holding_a_log() -> Self {
            Self {
                count: Cell::new(1),
                contents: RefCell::new(Ok(Some(COPIED_LOG.to_string()))),
                access: Cell::new(ClipboardAccess::Allowed),
                reads: Cell::new(0),
            }
        }

        fn set(&self, contents: Result<Option<String>, ClipboardError>) {
            self.count.set(self.count.get() + 1);
            *self.contents.borrow_mut() = contents;
        }

        fn copy(&self, text: &str) {
            self.set(Ok(Some(text.to_string())));
        }
    }

    impl ClipboardProbe for FakeClipboard {
        fn change_count(&self) -> u64 {
            self.count.get()
        }

        fn access(&self) -> ClipboardAccess {
            self.access.get()
        }

        fn read_text(&self) -> Result<Option<String>, ClipboardError> {
            self.reads.set(self.reads.get() + 1);
            self.contents.borrow().clone()
        }
    }

    #[derive(Default)]
    struct MemStore {
        saved: Mutex<Vec<String>>,
    }

    impl LogStore for MemStore {
        fn save(&self, text: &str) -> Result<String, String> {
            let mut saved = self.saved.lock().unwrap();
            saved.push(text.to_string());
            Ok(format!("/logs/{}.txt", saved.len()))
        }
    }

    fn sink() -> StoreLogSink<MemStore> {
        StoreLogSink::new(MemStore::default())
    }

    /// On the results screen, auto-save on, game focused.
    fn autosave_ctx() -> EngineCtx {
        let mut ctx = ctx();
        ctx.set_autosave(true);
        poll(&mut ctx, &results_screen(), &active(GAME_PID), &RecordingPresenter::default());
        ctx
    }

    fn shield(ctx: &EngineCtx) -> Option<ShieldStatus> {
        match ctx.state {
            OverlayState::Results { shield, .. } => Some(shield),
            _ => None,
        }
    }

    #[test]
    fn a_log_already_on_the_clipboard_is_never_saved() {
        let (clip, sink, mut ctx) = (FakeClipboard::holding_a_log(), sink(), autosave_ctx());
        assert_eq!(ctx.autosave(&clip, &sink), None);
        assert_eq!(ctx.autosave(&clip, &sink), None);
        assert_eq!(clip.reads.get(), 0);
        assert_eq!(shield(&ctx), Some(ShieldStatus::Up));
    }

    #[test]
    fn a_log_copied_on_the_results_screen_is_saved_once() {
        let (clip, sink, mut ctx) = (FakeClipboard::holding_a_log(), sink(), autosave_ctx());
        ctx.autosave(&clip, &sink);
        clip.copy(COPIED_LOG);
        assert_eq!(ctx.autosave(&clip, &sink), Some("/logs/1.txt".to_string()));
        assert_eq!(shield(&ctx), Some(ShieldStatus::Saved));
        assert_eq!(ctx.last_autosave(), Some("/logs/1.txt"));
        clip.copy(COPIED_LOG);
        assert_eq!(ctx.autosave(&clip, &sink), None, "nothing to save once the shield is down");
        assert_eq!(clip.reads.get(), 1);
    }

    #[test]
    fn non_text_and_non_log_copies_are_ignored() {
        let (clip, sink, mut ctx) = (FakeClipboard::holding_a_log(), sink(), autosave_ctx());
        ctx.autosave(&clip, &sink);
        clip.set(Ok(None));
        assert_eq!(ctx.autosave(&clip, &sink), None);
        clip.copy("hello");
        assert_eq!(ctx.autosave(&clip, &sink), None);
        assert_eq!(clip.reads.get(), 2);
        assert_eq!(ctx.autosave_error(), None);
        assert_eq!(shield(&ctx), Some(ShieldStatus::Up));
    }

    #[test]
    fn the_setting_off_never_reads() {
        let (clip, sink, mut ctx) = (FakeClipboard::holding_a_log(), sink(), autosave_ctx());
        ctx.set_autosave(false);
        ctx.autosave(&clip, &sink);
        clip.copy(COPIED_LOG);
        assert_eq!(ctx.autosave(&clip, &sink), None);
        assert_eq!(clip.reads.get(), 0);
    }

    #[test]
    fn copies_made_in_another_app_are_never_read() {
        let (clip, sink, mut ctx) = (FakeClipboard::holding_a_log(), sink(), autosave_ctx());
        let presenter = RecordingPresenter::default();
        ctx.autosave(&clip, &sink);
        poll(&mut ctx, &results_screen(), &active(OTHER_PID), &presenter);
        clip.copy(COPIED_LOG);
        assert_eq!(ctx.autosave(&clip, &sink), None);
        poll(&mut ctx, &results_screen(), &active(GAME_PID), &presenter);
        assert_eq!(ctx.autosave(&clip, &sink), None, "the other app's copy became the baseline");
        assert_eq!(clip.reads.get(), 0);
        clip.copy(COPIED_LOG);
        assert_eq!(ctx.autosave(&clip, &sink), Some("/logs/1.txt".to_string()));
    }

    #[test]
    fn a_failed_read_pauses_auto_save_until_it_is_turned_back_on() {
        let (clip, sink, mut ctx) = (FakeClipboard::holding_a_log(), sink(), autosave_ctx());
        ctx.autosave(&clip, &sink);
        clip.set(Err(ClipboardError::Unavailable("pasteboard busy".into())));
        assert_eq!(ctx.autosave(&clip, &sink), None);
        assert!(ctx.autosave_error().is_some());
        clip.copy(COPIED_LOG);
        assert_eq!(ctx.autosave(&clip, &sink), None);
        assert_eq!(clip.reads.get(), 1);
        ctx.set_autosave(false);
        ctx.set_autosave(true);
        assert_eq!(ctx.autosave_error(), None);
        ctx.autosave(&clip, &sink);
        clip.copy(COPIED_LOG);
        assert_eq!(ctx.autosave(&clip, &sink), Some("/logs/1.txt".to_string()));
    }

    #[test]
    fn denied_access_never_reads() {
        let (clip, sink, mut ctx) = (FakeClipboard::holding_a_log(), sink(), autosave_ctx());
        clip.access.set(ClipboardAccess::Denied);
        ctx.autosave(&clip, &sink);
        clip.copy(COPIED_LOG);
        assert_eq!(ctx.autosave(&clip, &sink), None);
        assert_eq!(clip.reads.get(), 0);
        assert_eq!(ctx.autosave_error(), Some(ClipboardError::Denied.to_string().as_str()));
    }

    #[test]
    fn undo_clears_the_autosaved_path_without_resaving() {
        let (clip, sink, mut ctx) = (FakeClipboard::holding_a_log(), sink(), autosave_ctx());
        ctx.autosave(&clip, &sink);
        clip.copy(COPIED_LOG);
        ctx.autosave(&clip, &sink);
        ctx.apply(OverlayEvent::SaveUndone);
        assert_eq!(ctx.autosave(&clip, &sink), None);
        assert_eq!(ctx.last_autosave(), None);
        assert_eq!(shield(&ctx), Some(ShieldStatus::Up));
        assert_eq!(clip.reads.get(), 1);
    }

    fn results_screen() -> ScriptedProbe {
```
Run `cargo test --quiet engine` — red (no `set_autosave` / `autosave`).

### Edit 36.2: engine imports
**File:** `RS/src/engine.rs`
old_str:
```
use crate::detection::{OcrResultsProbe, ResultsChange, ResultsProbe, ResultsTracker};
```
new_str:
```
use crate::clipboard::{ClipboardAccess, ClipboardError, ClipboardProbe, ClipboardWatch};
use crate::detection::{OcrResultsProbe, ResultsChange, ResultsProbe, ResultsTracker};
```

### Edit 36.3
**File:** `RS/src/engine.rs`
old_str:
```
use crate::platform::focus::WorkspaceFocusProbe;
```
new_str:
```
use crate::platform::clipboard::SystemClipboard;
use crate::platform::focus::WorkspaceFocusProbe;
```

### Edit 36.4
**File:** `RS/src/engine.rs`
old_str:
```
use crate::settings::{self, SharedSettings};
```
new_str:
```
use crate::settings::{self, SharedSettings};
use crate::sink::{LogSink, SubmitError, SubmitOutcome};
```

### Edit 36.5: payload
**File:** `RS/src/engine.rs`
old_str:
```
pub struct OverlayStatePayload {
    pub state: String,
}
```
new_str:
```
pub struct OverlayStatePayload {
    pub state: String,
    /// The shield went down because of a clipboard auto-save; `path` backs its Undo.
    pub autosaved: bool,
    pub path: Option<String>,
}
```

### Edit 36.6: ctx fields
**File:** `RS/src/engine.rs`
old_str:
```
    prompts: bool,
    overlay_error: Option<String>,
```
new_str:
```
    prompts: bool,
    autosave: bool,
    /// A failed or denied read; auto-save stays paused until the setting is turned back on.
    autosave_error: Option<String>,
    clipboard: ClipboardWatch,
    /// Cleared once the shield leaves `Saved` (Undo, next match).
    last_autosave: Option<String>,
    game_focused: bool,
    overlay_error: Option<String>,
```

### Edit 36.7: ctx init
**File:** `RS/src/engine.rs`
old_str:
```
            prompts: true,
            overlay_error: None,
```
new_str:
```
            prompts: true,
            autosave: false,
            autosave_error: None,
            clipboard: ClipboardWatch::new(),
            last_autosave: None,
            game_focused: false,
            overlay_error: None,
```

### Edit 36.8: remember focus
**File:** `RS/src/engine.rs`
old_str:
```
        let visible = focused && settled;
```
new_str:
```
        let visible = focused && settled;
        self.game_focused = focused;
```

### Edit 36.9: autosave
**File:** `RS/src/engine.rs`
old_str:
```
    pub fn set_prompts(&mut self, on: bool) {
        self.prompts = on;
    }
```
new_str:
```
    pub fn set_prompts(&mut self, on: bool) {
        self.prompts = on;
    }

    /// Turning the setting back on clears a paused session.
    pub fn set_autosave(&mut self, on: bool) {
        if on && !self.autosave {
            self.autosave_error = None;
        }
        self.autosave = on;
    }

    pub fn autosave_error(&self) -> Option<&str> {
        self.autosave_error.as_deref()
    }

    pub fn last_autosave(&self) -> Option<&str> {
        self.last_autosave.as_deref()
    }

    /// Saves a battle log copied after the results screen appeared; returns the saved path.
    pub fn autosave(&mut self, clipboard: &impl ClipboardProbe, sink: &dyn LogSink) -> Option<String> {
        let shield = match self.state {
            OverlayState::Results { shield, .. } => Some(shield),
            _ => None,
        };
        if shield != Some(ShieldStatus::Saved) {
            self.last_autosave = None;
        }
        if !self.autosave || self.autosave_error.is_some() || shield.is_none() {
            self.clipboard.disarm();
            return None;
        }
        let count = clipboard.change_count();
        // Baseline on entering results; re-baseline while unfocused so other apps' copies are never read.
        if !self.clipboard.is_armed() || !self.game_focused {
            self.clipboard.arm(count);
            return None;
        }
        if !self.clipboard.changed(count) || shield == Some(ShieldStatus::Saved) {
            return None;
        }
        if clipboard.access() == ClipboardAccess::Denied {
            self.autosave_error = Some(ClipboardError::Denied.to_string());
            return None;
        }
        match clipboard.read_text() {
            Ok(Some(text)) => self.submit_copied(&text, sink),
            Ok(None) => None,
            Err(e) => {
                self.autosave_error = Some(e.to_string());
                None
            }
        }
    }

    fn submit_copied(&mut self, text: &str, sink: &dyn LogSink) -> Option<String> {
        match sink.submit(text) {
            Ok(SubmitOutcome::Saved { path }) => {
                self.apply(OverlayEvent::LogSaved);
                self.last_autosave = Some(path.clone());
                Some(path)
            }
            Ok(SubmitOutcome::AlreadySaved) | Err(SubmitError::NotABattleLog) => None,
            Err(SubmitError::Store(e)) => {
                warn!("clipboard auto-save couldn't store the log: {e}");
                None
            }
        }
    }
```

### Edit 36.10: run takes the sink
**File:** `RS/src/engine.rs`
old_str:
```
    inbox: Receiver<OverlayEvent>,
    settings: SharedSettings,
) {
```
new_str:
```
    inbox: Receiver<OverlayEvent>,
    settings: SharedSettings,
    sink: Arc<dyn LogSink>,
) {
```

### Edit 36.11
**File:** `RS/src/engine.rs`
old_str:
```
    let focus = WorkspaceFocusProbe;
```
new_str:
```
    let focus = WorkspaceFocusProbe;
    let clipboard = SystemClipboard;
```

### Edit 36.12
**File:** `RS/src/engine.rs`
old_str:
```
    let mut published: Option<OverlayState> = None;
    let mut published_error: Option<String> = None;
```
new_str:
```
    let mut published: Option<(OverlayState, Option<String>)> = None;
    let mut published_error: Option<String> = None;
    let mut published_clipboard: Option<String> = None;
```

### Edit 36.13
**File:** `RS/src/engine.rs`
old_str:
```
        ctx.set_prompts(settings::current(&settings).prompt_after_match);
```
new_str:
```
        let current = settings::current(&settings);
        ctx.set_prompts(current.prompt_after_match);
        ctx.set_autosave(current.clipboard_autosave);
```

### Edit 36.14
**File:** `RS/src/engine.rs`
old_str:
```
        publish(&app, &state_cell, &mut published, ctx.state);
        publish_error(&app, &mut published_error, ctx.state, ctx.overlay_error());
```
new_str:
```
        ctx.autosave(&clipboard, sink.as_ref());
        publish(&app, &state_cell, &mut published, ctx.state, ctx.last_autosave());
        publish_error(&app, &mut published_error, ctx.state, ctx.overlay_error());
        publish_clipboard_error(&app, &mut published_clipboard, ctx.state, ctx.autosave_error());
```

### Edit 36.15: publish carries the autosave
**File:** `RS/src/engine.rs`
old_str:
```
fn publish(app: &AppHandle, state_cell: &Mutex<OverlayState>, published: &mut Option<OverlayState>, state: OverlayState) {
    if let Ok(mut cell) = state_cell.lock() {
        *cell = state;
    }
    if *published == Some(state) {
        return;
    }
    *published = Some(state);
    let status = CaptureStatus::new(state, status_message(state), None);
    info!(state = %status.state, "{}", status.message);
    if let Err(e) = app.emit(CAPTURE_STATUS_EVENT, &status) {
        warn!("failed to emit capture status: {e}");
    }
    if let Err(e) = app.emit(OVERLAY_STATE_EVENT, OverlayStatePayload { state: state.name().to_string() }) {
        warn!("failed to emit overlay state: {e}");
    }
}
```
new_str:
```
fn publish(
    app: &AppHandle,
    state_cell: &Mutex<OverlayState>,
    published: &mut Option<(OverlayState, Option<String>)>,
    state: OverlayState,
    autosaved: Option<&str>,
) {
    if let Ok(mut cell) = state_cell.lock() {
        *cell = state;
    }
    if published.as_ref().is_some_and(|(s, p)| *s == state && p.as_deref() == autosaved) {
        return;
    }
    let state_changed = published.as_ref().is_none_or(|(s, _)| *s != state);
    *published = Some((state, autosaved.map(str::to_string)));
    if state_changed {
        let status = CaptureStatus::new(state, status_message(state), None);
        info!(state = %status.state, "{}", status.message);
        if let Err(e) = app.emit(CAPTURE_STATUS_EVENT, &status) {
            warn!("failed to emit capture status: {e}");
        }
    }
    let payload = OverlayStatePayload {
        state: state.name().to_string(),
        autosaved: autosaved.is_some(),
        path: autosaved.map(str::to_string),
    };
    if let Err(e) = app.emit(OVERLAY_STATE_EVENT, payload) {
        warn!("failed to emit overlay state: {e}");
    }
}
```

### Edit 36.16: clipboard pause in the event history
**File:** `RS/src/engine.rs`
old_str:
```
fn status_message(state: OverlayState) -> &'static str {
```
new_str:
```
/// Surfaces a paused clipboard auto-save (read failed or access denied) in the Help tab history.
fn publish_clipboard_error(app: &AppHandle, published: &mut Option<String>, state: OverlayState, error: Option<&str>) {
    if published.as_deref() == error {
        return;
    }
    *published = error.map(str::to_string);
    let status = match error {
        Some(e) => CaptureStatus::new(state, "Clipboard auto-save paused", Some(e.to_string())),
        None => CaptureStatus::new(state, "Clipboard auto-save resumed", None),
    };
    if let Err(e) = app.emit(CAPTURE_STATUS_EVENT, &status) {
        warn!("failed to emit capture status: {e}");
    }
}

fn status_message(state: OverlayState) -> &'static str {
```

### Edit 36.17: lib.rs keeps a sink handle for the engine
**File:** `RS/src/lib.rs`
old_str:
```
            app.manage(sink);
```
new_str:
```
            app.manage(sink.clone());
```

### Edit 36.18
**File:** `RS/src/lib.rs`
old_str:
```
            std::thread::spawn(move || engine::run(handle, state_cell, presenter, inbox, shared));
```
new_str:
```
            std::thread::spawn(move || engine::run(handle, state_cell, presenter, inbox, shared, sink));
```

### Edit 36.19: UI event type
**File:** `UI/src/lib/tauri.ts`
old_str:
```
export interface OverlayStateEvent {
  state: string;
}
```
new_str:
```
export interface OverlayStateEvent {
  autosaved: boolean;
  path: null | string;
  state: string;
}
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet && cargo clippy --quiet -- -D warnings
cd ../ui && pnpm typecheck
```

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): auto-save battle logs copied on the results screen"
```

---

## Task 37: Undo, delete, and reveal for saved logs

### Edit 37.1: dedupe test first
**File:** `RS/src/dedupe.rs`
old_str:
```
    #[test]
    fn insert_then_not_new() {
```
new_str:
```
    #[test]
    fn forget_makes_text_new_again() {
        let mut seen = SeenHashes::new();
        seen.insert("log one");
        assert!(seen.forget("log one"));
        assert!(seen.is_new("log one"));
        assert!(!seen.forget("log one"));
    }

    #[test]
    fn insert_then_not_new() {
```

### Edit 37.2: forget
**File:** `RS/src/dedupe.rs`
old_str:
```
    pub fn insert(&mut self, text: &str) -> bool {
        self.seen.insert(hash(text))
    }
```
new_str:
```
    pub fn insert(&mut self, text: &str) -> bool {
        self.seen.insert(hash(text))
    }

    /// Drop `text` after Undo/Delete so the same log can be saved again. True if it was present.
    pub fn forget(&mut self, text: &str) -> bool {
        self.seen.remove(&hash(text))
    }
```

### Edit 37.3: sink test first
**File:** `RS/src/sink.rs`
old_str:
```
    #[test]
    fn a_repeat_paste_is_already_saved() {
```
new_str:
```
    #[test]
    fn a_forgotten_log_saves_again() {
        let sink = StoreLogSink::new(MemStore::default());
        sink.submit(LOG).unwrap();
        sink.forget(&format!("\n{LOG}  "));
        assert!(matches!(sink.submit(LOG), Ok(SubmitOutcome::Saved { .. })));
        assert_eq!(sink.store.saved.lock().unwrap().len(), 2);
    }

    #[test]
    fn a_repeat_paste_is_already_saved() {
```

### Edit 37.4: sink trait
**File:** `RS/src/sink.rs`
old_str:
```
pub trait LogSink: Send + Sync {
    fn submit(&self, text: &str) -> Result<SubmitOutcome, SubmitError>;
}
```
new_str:
```
pub trait LogSink: Send + Sync {
    fn submit(&self, text: &str) -> Result<SubmitOutcome, SubmitError>;
    /// The log's file was trashed; let the same text save again.
    fn forget(&self, text: &str);
}
```

### Edit 37.5: sink impl
**File:** `RS/src/sink.rs`
old_str:
```
        let path = self.store.save(text).map_err(SubmitError::Store)?;
        seen.insert(key);
        Ok(SubmitOutcome::Saved { path })
    }
```
new_str:
```
        let path = self.store.save(text).map_err(SubmitError::Store)?;
        seen.insert(key);
        Ok(SubmitOutcome::Saved { path })
    }

    fn forget(&self, text: &str) {
        if let Ok(mut seen) = self.seen.lock() {
            seen.forget(text.trim());
        }
    }
```

### Edit 37.6: logs tests first
**File:** `RS/src/logs.rs`
old_str:
```
    #[test]
    fn parses_created_ms_from_ptcgl_name() {
```
new_str:
```
    #[test]
    fn file_name_of_keeps_only_the_last_component() {
        assert_eq!(file_name_of("/Users/me/logs/ptcgl-1.txt"), Ok("ptcgl-1.txt".to_string()));
        assert!(file_name_of("/").is_err());
        assert!(file_name_of("").is_err());
    }

    // Successful trashing touches the real Trash, so it's covered by the manual check instead.
    #[test]
    fn trash_log_refuses_before_touching_anything() {
        let dir = TempDir::new("trash");
        assert!(trash_log(dir.path(), "../secret.txt").is_err());
        assert!(trash_log(dir.path(), "ptcgl-1700000000000000000.txt").is_err(), "missing file");
    }

    #[test]
    fn parses_created_ms_from_ptcgl_name() {
```

### Edit 37.7: trash and file name helpers
**File:** `RS/src/logs.rs`
old_str:
```
/// Open a file without following symlinks. On Unix this is atomic via
```
new_str:
```
/// Move one captured log to the Trash. Returns its text so the session dedupe can forget it.
pub fn trash_log(dir: &Path, file_name: &str) -> Result<String, String> {
    let text = read_log(dir, file_name)?;
    let path = resolve_log_path(dir, file_name)?;
    move_to_trash(&path).map_err(|e| format!("couldn't move the log to the Trash: {e}"))?;
    Ok(text)
}

fn move_to_trash(path: &Path) -> Result<(), trash::Error> {
    #[allow(unused_mut)]
    let mut trash = trash::TrashContext::default();
    // The default Finder method needs Automation permission and plays a sound.
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        trash.set_delete_method(DeleteMethod::NsFileManager);
    }
    trash.delete(path)
}

/// The bare file name of a saved path (e.g. from `overlay://state`), for `resolve_log_path`.
pub fn file_name_of(path: &str) -> Result<String, String> {
    Path::new(path)
        .file_name()
        .and_then(|name| name.to_str())
        .map(str::to_string)
        .ok_or_else(|| format!("invalid log path: {path}"))
}

/// Open a file without following symlinks. On Unix this is atomic via
```

### Edit 37.8: crates
**File:** `RS/Cargo.toml`
old_str:
```
unicode-normalization = "0.1"
```
new_str:
```
unicode-normalization = "0.1"
trash = "5"
# 2.6+ needs rustc 1.90; the toolchain is 1.86.
tauri-plugin-opener = "~2.5"
```

### Edit 37.9: commands imports
**File:** `RS/src/commands.rs`
old_str:
```
use tauri::{AppHandle, Emitter, Manager, State};
```
new_str:
```
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;
```

### Edit 37.10: commands
**File:** `RS/src/commands.rs`
old_str:
```
#[tauri::command]
pub fn set_drawer_open(
```
new_str:
```
fn trash_and_forget(settings: &SharedSettings, sink: &dyn LogSink, file_name: &str) -> Result<(), String> {
    let text = logs::trash_log(&output_dir(settings), file_name)?;
    sink.forget(&text);
    Ok(())
}

#[tauri::command]
pub fn delete_log(
    file_name: String,
    settings: State<'_, SharedSettings>,
    sink: State<'_, Arc<dyn LogSink>>,
) -> Result<(), String> {
    trash_and_forget(settings.inner(), sink.inner().as_ref(), &file_name)
}

/// Undo the latest save: trash it, forget it, and put the shield back up.
#[tauri::command]
pub fn undo_last_save(
    path: String,
    settings: State<'_, SharedSettings>,
    sink: State<'_, Arc<dyn LogSink>>,
    events: State<'_, Sender<OverlayEvent>>,
) -> Result<(), String> {
    let file_name = logs::file_name_of(&path)?;
    trash_and_forget(settings.inner(), sink.inner().as_ref(), &file_name)?;
    let _ = events.send(OverlayEvent::SaveUndone);
    Ok(())
}

#[tauri::command]
pub fn reveal_log(file_name: String, settings: State<'_, SharedSettings>, app: AppHandle) -> Result<(), String> {
    let path = logs::resolve_log_path(&output_dir(&settings), &file_name)?;
    app.opener().reveal_item_in_dir(path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_drawer_open(
```

### Edit 37.11: plugin
**File:** `RS/src/lib.rs`
old_str:
```
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
```
new_str:
```
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
```

### Edit 37.12: handlers
**File:** `RS/src/lib.rs`
old_str:
```
            commands::request_clipboard_access,
```
new_str:
```
            commands::request_clipboard_access,
            commands::delete_log,
            commands::undo_last_save,
            commands::reveal_log,
```

### Edit 37.13: UI bindings
**File:** `UI/src/lib/tauri.ts`
old_str:
```
export const requestClipboardAccess = () => invoke<ClipboardAccess>("request_clipboard_access");
```
new_str:
```
export const requestClipboardAccess = () => invoke<ClipboardAccess>("request_clipboard_access");
export const deleteLog = (fileName: string) => invoke<void>("delete_log", { fileName });
export const undoLastSave = (path: string) => invoke<void>("undo_last_save", { path });
export const revealLog = (fileName: string) => invoke<void>("reveal_log", { fileName });
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet && cargo clippy --quiet -- -D warnings
cd ../ui && pnpm typecheck
```

### Commit
```bash
git add -A apps/battle-log-capture Cargo.lock && git commit -m "feat(capture): add undo, delete, and reveal for saved logs"
```
(`Cargo.lock` is wherever `cargo` wrote it — `git status` first.)

---

## Task 38: Adding the folder picker and diagnostics

### Edit 38.1: new file `RS/src/diagnostics.rs` (test included)
```rust
//! The system half of "Copy diagnostics"; the Help tab appends its event history.

use crate::clipboard::ClipboardAccess;

/// No paths or player name: diagnostics get pasted into public bug reports.
#[derive(Debug, Clone)]
pub struct Diagnostics {
    pub version: String,
    pub os: String,
    pub state: String,
    pub screen_recording: bool,
    pub clipboard_access: ClipboardAccess,
    pub prompt_after_match: bool,
    pub clipboard_autosave: bool,
    pub saved_logs: Result<usize, String>,
}

impl Diagnostics {
    pub fn report(&self) -> String {
        let on = |b: bool| if b { "on" } else { "off" };
        let saved_logs = match &self.saved_logs {
            Ok(n) => n.to_string(),
            Err(e) => format!("unavailable ({e})"),
        };
        [
            format!("Battle Log Capture {}", self.version),
            format!("OS: {}", self.os),
            format!("State: {}", self.state),
            format!("Screen Recording: {}", if self.screen_recording { "granted" } else { "not granted" }),
            format!("Clipboard access: {}", clipboard_label(self.clipboard_access)),
            format!("Prompt to save after each match: {}", on(self.prompt_after_match)),
            format!("Clipboard auto-save: {}", on(self.clipboard_autosave)),
            format!("Saved logs: {saved_logs}"),
        ]
        .join("\n")
    }
}

fn clipboard_label(access: ClipboardAccess) -> &'static str {
    match access {
        ClipboardAccess::Default => "not asked yet",
        ClipboardAccess::Ask => "ask each time",
        ClipboardAccess::Allowed => "allowed",
        ClipboardAccess::Denied => "denied",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn report_lists_every_field() {
        let d = Diagnostics {
            version: "0.1.0".into(),
            os: "macos aarch64".into(),
            state: "Results".into(),
            screen_recording: true,
            clipboard_access: ClipboardAccess::Ask,
            prompt_after_match: true,
            clipboard_autosave: false,
            saved_logs: Ok(12),
        };
        assert_eq!(
            d.report(),
            "Battle Log Capture 0.1.0\nOS: macos aarch64\nState: Results\nScreen Recording: granted\n\
             Clipboard access: ask each time\nPrompt to save after each match: on\n\
             Clipboard auto-save: off\nSaved logs: 12"
        );
    }

    #[test]
    fn an_unreadable_folder_is_reported_not_fatal() {
        let d = Diagnostics {
            version: "0.1.0".into(),
            os: "macos".into(),
            state: "NoWindow".into(),
            screen_recording: false,
            clipboard_access: ClipboardAccess::Default,
            prompt_after_match: false,
            clipboard_autosave: false,
            saved_logs: Err("permission denied".into()),
        };
        assert!(d.report().ends_with("Saved logs: unavailable (permission denied)"));
    }
}
```

### Edit 38.2: module
**File:** `RS/src/lib.rs`
old_str:
```
pub mod dedupe;
```
new_str:
```
pub mod dedupe;
pub mod diagnostics;
```
Run `cargo test --quiet diagnostics` — green (pure); the commands below are the untested shell.

### Edit 38.3: crate
**File:** `RS/Cargo.toml`
old_str:
```
tauri-plugin-opener = "~2.5"
```
new_str:
```
tauri-plugin-opener = "~2.5"
tauri-plugin-dialog = "2"
```

### Edit 38.4: plugin
**File:** `RS/src/lib.rs`
old_str:
```
        .plugin(tauri_plugin_opener::init())
```
new_str:
```
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
```

### Edit 38.5: commands imports
**File:** `RS/src/commands.rs`
old_str:
```
use tauri_plugin_opener::OpenerExt;
```
new_str:
```
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
```

### Edit 38.6
**File:** `RS/src/commands.rs`
old_str:
```
use crate::ports::OverlayPresenter;
```
new_str:
```
use crate::diagnostics::Diagnostics;
use crate::platform::permission::ScreenRecordingAccess;
use crate::ports::{OverlayPresenter, ScreenCaptureAccess};
```

### Edit 38.7: commands
**File:** `RS/src/commands.rs`
old_str:
```
#[tauri::command]
pub fn set_drawer_open(
```
new_str:
```
/// Native folder picker starting at the current folder; `None` when cancelled. The UI saves the
/// choice through `save_settings`. Async so the blocking dialog waits off the main thread.
#[tauri::command]
pub async fn pick_output_dir(app: AppHandle) -> Option<String> {
    let current = settings::current(&app.state::<SharedSettings>()).output_dir;
    app.dialog()
        .file()
        .set_directory(current)
        .blocking_pick_folder()
        .and_then(|picked| picked.into_path().ok())
        .map(|path| path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn get_diagnostics(
    app: AppHandle,
    state: State<'_, Arc<Mutex<OverlayState>>>,
    settings: State<'_, SharedSettings>,
) -> String {
    let current = settings::current(&settings);
    Diagnostics {
        version: app.package_info().version.to_string(),
        os: format!("{} {}", std::env::consts::OS, std::env::consts::ARCH),
        state: state.lock().map(|s| s.name().to_string()).unwrap_or_else(|_| "unknown".into()),
        screen_recording: ScreenRecordingAccess.is_authorized(),
        clipboard_access: SystemClipboard.access(),
        prompt_after_match: current.prompt_after_match,
        clipboard_autosave: current.clipboard_autosave,
        saved_logs: logs::list_logs(&PathBuf::from(&current.output_dir)).map(|logs| logs.len()),
    }
    .report()
}

#[tauri::command]
pub fn set_drawer_open(
```

### Edit 38.8: handlers
**File:** `RS/src/lib.rs`
old_str:
```
            commands::reveal_log,
```
new_str:
```
            commands::reveal_log,
            commands::pick_output_dir,
            commands::get_diagnostics,
```

### Edit 38.9: UI bindings
**File:** `UI/src/lib/tauri.ts`
old_str:
```
export const revealLog = (fileName: string) => invoke<void>("reveal_log", { fileName });
```
new_str:
```
export const revealLog = (fileName: string) => invoke<void>("reveal_log", { fileName });
export const pickOutputDir = () => invoke<null | string>("pick_output_dir");
export const getDiagnostics = () => invoke<string>("get_diagnostics");
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet && cargo clippy --quiet -- -D warnings
cd ../ui && pnpm typecheck
```

### Commit
```bash
git add -A apps/battle-log-capture Cargo.lock && git commit -m "feat(capture): add the output folder picker and diagnostics report"
```

---

## Task 39: Adding the menu-bar tray

> **Dropped (reverted after implementation).** The drawer handle is the single entry point, and macOS
> hid the tray behind the notch in testing. The edits below are kept for the record only; skip them.

### Edit 39.1: new file `RS/src/tray.rs` (test included)
```rust
//! Menu-bar tray: status line, the two capture toggles, and quick actions.

use tauri::menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_opener::OpenerExt;
use tracing::warn;

use crate::clipboard::{ClipboardAccess, ClipboardProbe};
use crate::commands::apply_settings;
use crate::overlay_state::{OverlayState, ShieldStatus};
use crate::platform::clipboard::SystemClipboard;
use crate::settings::{self, Settings, SharedSettings};

const PROMPTS_ID: &str = "prompts";
const CLIPBOARD_ID: &str = "clipboard";
const OPEN_ID: &str = "open";
const FOLDER_ID: &str = "folder";
const QUIT_ID: &str = "quit";

/// Kept in app state so settings changes and engine state updates reach the menu.
pub struct TrayHandles {
    status: MenuItem<Wry>,
    prompts: CheckMenuItem<Wry>,
    clipboard: CheckMenuItem<Wry>,
}

impl TrayHandles {
    pub fn sync_settings(&self, s: &Settings) {
        let _ = self.prompts.set_checked(s.prompt_after_match);
        let _ = self.clipboard.set_checked(s.clipboard_autosave);
    }

    pub fn set_status(&self, state: OverlayState) {
        let _ = self.status.set_text(status_line(state));
    }
}

/// Mirrors the hub's status chip.
pub fn status_line(state: OverlayState) -> &'static str {
    match state {
        OverlayState::PermissionRequired => "Permission needed",
        OverlayState::NoWindow => "Waiting for the game",
        OverlayState::InMatch => "Watching",
        OverlayState::Results { shield: ShieldStatus::Saved, .. } => "Saved",
        OverlayState::Results { .. } => "Ready to save",
    }
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let current = settings::current(&app.state::<SharedSettings>());
    let status = MenuItem::with_id(app, "status", status_line(OverlayState::NoWindow), false, None::<&str>)?;
    let prompts = CheckMenuItem::with_id(
        app,
        PROMPTS_ID,
        "Prompt to save after each match",
        true,
        current.prompt_after_match,
        None::<&str>,
    )?;
    let clipboard = CheckMenuItem::with_id(
        app,
        CLIPBOARD_ID,
        "Save Battle Logs from the clipboard automatically",
        true,
        current.clipboard_autosave,
        None::<&str>,
    )?;
    let open = MenuItem::with_id(app, OPEN_ID, "Open Battle Log Capture", true, None::<&str>)?;
    let folder = MenuItem::with_id(app, FOLDER_ID, "Open logs folder", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT_ID, "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &status,
            &PredefinedMenuItem::separator(app)?,
            &prompts,
            &clipboard,
            &PredefinedMenuItem::separator(app)?,
            &open,
            &folder,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    let mut tray = TrayIconBuilder::with_id("main")
        .menu(&menu)
        .tooltip("Battle Log Capture")
        .on_menu_event(on_menu_event);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    app.manage(TrayHandles { status, prompts, clipboard });
    Ok(())
}

fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        PROMPTS_ID => toggle(app, PROMPTS_ID),
        CLIPBOARD_ID => toggle(app, CLIPBOARD_ID),
        OPEN_ID => crate::show_main(app),
        FOLDER_ID => open_logs_folder(app),
        QUIT_ID => app.exit(0),
        _ => {}
    }
}

/// The check item has already flipped itself; persist its new value through the shared path.
fn toggle(app: &AppHandle, id: &str) {
    let Some(handles) = app.try_state::<TrayHandles>() else { return };
    let shared = app.state::<SharedSettings>();
    let before = settings::current(&shared);
    let item = if id == PROMPTS_ID { &handles.prompts } else { &handles.clipboard };
    let Ok(on) = item.is_checked() else { return };
    let mut next = before.clone();
    if id == PROMPTS_ID {
        next.prompt_after_match = on;
    } else {
        next.clipboard_autosave = on;
    }
    if let Err(e) = apply_settings(app, next) {
        warn!("tray couldn't save settings: {e}");
        handles.sync_settings(&before);
        return;
    }
    if id == CLIPBOARD_ID && on && !before.clipboard_autosave && SystemClipboard.access() == ClipboardAccess::Default {
        // Show macOS's paste alert now, from the menu, not mid-match.
        std::thread::spawn(|| {
            let _ = SystemClipboard.read_text();
        });
    }
}

fn open_logs_folder(app: &AppHandle) {
    let dir = settings::current(&app.state::<SharedSettings>()).output_dir;
    if let Err(e) = std::fs::create_dir_all(&dir) {
        warn!("couldn't create the logs folder: {e}");
        return;
    }
    if let Err(e) = app.opener().open_path(dir, None::<&str>) {
        warn!("couldn't open the logs folder: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::overlay_geometry::ScreenRect;

    #[test]
    fn status_line_follows_the_state() {
        let rect = Some(ScreenRect { x: 0.0, y: 0.0, width: 1.0, height: 1.0 });
        assert_eq!(status_line(OverlayState::NoWindow), "Waiting for the game");
        assert_eq!(status_line(OverlayState::InMatch), "Watching");
        assert_eq!(status_line(OverlayState::PermissionRequired), "Permission needed");
        assert_eq!(status_line(OverlayState::Results { shield: ShieldStatus::Up, continue_rect: rect }), "Ready to save");
        assert_eq!(status_line(OverlayState::Results { shield: ShieldStatus::Dismissed, continue_rect: None }), "Ready to save");
        assert_eq!(status_line(OverlayState::Results { shield: ShieldStatus::Saved, continue_rect: None }), "Saved");
    }
}
```
### Edit 39.2: module
**File:** `RS/src/lib.rs`
old_str:
```
pub mod title;
```
new_str:
```
pub mod title;
pub mod tray;
```

### Edit 39.3: tray feature
**File:** `RS/Cargo.toml`
old_str:
```
tauri = { version = "2", features = ["macos-private-api"] }
```
new_str:
```
tauri = { version = "2", features = ["macos-private-api", "tray-icon"] }
```

### Edit 39.4: build the tray after settings are shared
**File:** `RS/src/lib.rs`
old_str:
```
            app.manage(shared.clone());
```
new_str:
```
            app.manage(shared.clone());
            tray::build(app.handle())?;
```

### Edit 39.5: the tray opens the main window
**File:** `RS/src/lib.rs`
old_str:
```
fn show_main(app: &tauri::AppHandle) {
```
new_str:
```
pub(crate) fn show_main(app: &tauri::AppHandle) {
```

### Edit 39.6: settings changes sync the tray
**File:** `RS/src/commands.rs`
old_str:
```
    settings::replace(&app.state::<SharedSettings>(), next.clone());
```
new_str:
```
    settings::replace(&app.state::<SharedSettings>(), next.clone());
    if let Some(tray) = app.try_state::<TrayHandles>() {
        tray.sync_settings(&next);
    }
```

### Edit 39.7
**File:** `RS/src/commands.rs`
old_str:
```
use crate::sink::{LogSink, SubmitError, SubmitOutcome};
```
new_str:
```
use crate::sink::{LogSink, SubmitError, SubmitOutcome};
use crate::tray::TrayHandles;
```

### Edit 39.8: state changes update the status line
**File:** `RS/src/engine.rs`
old_str:
```
        info!(state = %status.state, "{}", status.message);
```
new_str:
```
        info!(state = %status.state, "{}", status.message);
        if let Some(tray) = app.try_state::<TrayHandles>() {
            tray.set_status(state);
        }
```

### Edit 39.9
**File:** `RS/src/engine.rs`
old_str:
```
use tauri::{AppHandle, Emitter};
```
new_str:
```
use tauri::{AppHandle, Emitter, Manager};
```

### Edit 39.10
**File:** `RS/src/engine.rs`
old_str:
```
use crate::sink::{LogSink, SubmitError, SubmitOutcome};
```
new_str:
```
use crate::sink::{LogSink, SubmitError, SubmitOutcome};
use crate::tray::TrayHandles;
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet && cargo clippy --quiet -- -D warnings
```
Manual (`pnpm tauri dev`): the tray shows the status line, which follows the game (Waiting →
Watching → Ready to save → Saved). Toggling either checkbox updates Settings in the open
window, and the reverse also works. "Open logs folder" opens Finder. Quit exits.

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): add a menu-bar tray with status and capture toggles"
```

---

## Task 40: Detecting first run

There's no unit test: `exists` is a one-line filesystem check. It's covered by the manual step below.

### Edit 40.1
**File:** `RS/src/settings.rs`
old_str:
```
pub fn load() -> Settings {
```
new_str:
```
/// No settings file yet means first-run setup hasn't finished.
pub fn exists() -> bool {
    settings_path().exists()
}

pub fn load() -> Settings {
```

### Edit 40.2: command (live, so it flips once setup saves)
**File:** `RS/src/commands.rs`
old_str:
```
/// Broadcast so every window and the tray reflect the latest settings.
```
new_str:
```
#[tauri::command]
pub fn is_first_run() -> bool {
    !settings::exists()
}

/// Broadcast so every window and the tray reflect the latest settings.
```

### Edit 40.3: show the main window for setup
**File:** `RS/src/lib.rs`
old_str:
```
            if !ScreenRecordingAccess.is_authorized() {
```
new_str:
```
            if !settings::exists() || !ScreenRecordingAccess.is_authorized() {
```

### Edit 40.4: handler
**File:** `RS/src/lib.rs`
old_str:
```
            commands::get_diagnostics,
```
new_str:
```
            commands::get_diagnostics,
            commands::is_first_run,
```

### Edit 40.5: UI binding
**File:** `UI/src/lib/tauri.ts`
old_str:
```
export const getDiagnostics = () => invoke<string>("get_diagnostics");
```
new_str:
```
export const getDiagnostics = () => invoke<string>("get_diagnostics");
export const isFirstRun = () => invoke<boolean>("is_first_run");
```

### Test
```bash
cd apps/battle-log-capture/src-tauri && cargo test --quiet && cargo clippy --quiet -- -D warnings
cd ../ui && pnpm test && pnpm typecheck && pnpm lint
```
Manual: move `settings.json` aside (path: `settings::settings_path()`) and launch. The main window
opens and `isFirstRun()` returns `true`. Save settings once and it returns `false` without
relaunching. Restore the file.

### Commit
```bash
git add -A apps/battle-log-capture && git commit -m "feat(capture): detect first run and open the main window for setup"
```

---

## After Task 40 (before opening PR 1)

Run the whole set once: `cargo test`, `cargo clippy -- -D warnings`, and `pnpm test && pnpm typecheck && pnpm lint` in `UI` and `PUI`.
Then do a manual pass on macOS 15.4+ (`pnpm tauri dev` against PTCG Live). Record the results
here and fix the spec if anything disagrees:

1. **`changeCount` never prompts.** Turn clipboard auto-save on in a fresh state where Settings
   shows `default`. Only the one deliberate read from `request_clipboard_access` may
   alert. Play a match without copying, and confirm no alert appears.
2. **Read on the engine thread.** Set access to Ask. On the results screen, press the game's
   copy button. Note whether the alert blocks the engine loop (overlays freeze until answered)
   and whether the read returns the text after Allow. If it blocks, move the read onto a worker
   thread in a follow-up task.
3. **Auto-save end to end.** Copy on the results screen → shield drops, `overlay://state` has
   `autosaved: true` + a path, file exists. Then `undoLastSave(path)` from the devtools console →
   the file is in the Trash with Put Back available, the shield returns, and pasting the same log
   saves again.
4. **Denied.** Set access to Always Deny in System Settings, then copy on the results screen →
   the Help history shows "Clipboard auto-save paused" and nothing is read. Turning the setting
   off and on resumes it.
5. **Other apps.** On the results screen, switch to another app, copy a battle log there, and
   switch back. It must not auto-save.
6. **Delete, reveal, and folder picker** work as described in their tasks (exercise from the devtools console until PR 2 adds the UI).

Then open PR 1 (Tasks 27–40) using `.github/pull_request_template.md`.
