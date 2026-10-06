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
