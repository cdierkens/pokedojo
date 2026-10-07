# Battle-log Capture Overlay — Implementation Plan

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
- **Task 39: Adding the tray** — `lib.rs` + new `tray.rs` (status line, two checkboxes synced via `settings://changed`, Open, Open logs folder, Quit), `tray-icon` feature. Depends: 31.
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
