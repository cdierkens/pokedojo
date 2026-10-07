//! Pure overlay geometry: where the capture tab and Continue shield sit for a
//! given game window. All values are in points (window geometry units), never
//! captured-frame pixels.

use crate::buttons::battle_log_region;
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
    if expanded && anchor != TabAnchor::Corner {
        // Expanded on the results screen: sit above the Battle Log tab so it stays clickable.
        let clear_bottom = gy + gh * f64::from(battle_log_region().y0) - TAB_INSET_PT;
        return ScreenRect { x: center_x, y: (clear_bottom - height).max(gy), width, height };
    }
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
    fn expanded_center_tabs_sit_above_the_battle_log_region() {
        let g = game();
        let region_top = f64::from(g.y) + f64::from(g.height) * f64::from(crate::buttons::battle_log_region().y0);
        for anchor in [TabAnchor::Center, TabAnchor::CenterTucked] {
            let r = tab_rect(&g, anchor, true);
            assert_eq!((r.x, r.width, r.height), (560.0, 360.0, 220.0));
            assert!(r.y + r.height <= region_top, "{anchor:?} bottom {} must clear the Battle Log tab at {region_top}", r.y + r.height);
        }
    }

    #[test]
    fn expanded_center_tab_stays_inside_a_short_window() {
        let g = WindowInfo { title: "x".into(), pid: 4242, x: 0, y: 40, width: 800, height: 300 };
        assert_eq!(tab_rect(&g, TabAnchor::Center, true).y, 40.0);
    }

    #[test]
    fn tucked_tab_is_a_sliver_flush_with_the_bottom() {
        let r = tab_rect(&game(), TabAnchor::CenterTucked, false);
        assert_eq!(r, ScreenRect { x: 680.0, y: 790.0, width: 120.0, height: 8.0 });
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
