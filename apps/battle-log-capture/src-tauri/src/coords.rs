/// A point in screen or window-local pixel coordinates.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}

/// Convert a window-local point to screen coordinates by adding the window origin.
pub fn window_to_screen(window_origin: Point, local: Point) -> Point {
    Point { x: window_origin.x + local.x, y: window_origin.y + local.y }
}

/// Center of a rectangle given its top-left corner and pixel size.
pub fn rect_center(top_left: Point, size: (u32, u32)) -> Point {
    Point {
        x: top_left.x + (size.0 as i32) / 2,
        y: top_left.y + (size.1 as i32) / 2,
    }
}

/// Uniform scale from captured-frame pixels to window points. Screen capture on
/// a Retina display returns 2x pixels while the window geometry (and hence
/// `window.x`/`window.y` and click targets) is in points, so frame-local pixel
/// coordinates must be divided by this before being offset by the window origin.
/// Returns 1.0 when the frame is narrower than the window (defensive).
pub fn frame_to_point_scale(frame_px: u32, window_pt: u32) -> f32 {
    if frame_px == 0 || window_pt == 0 || frame_px <= window_pt {
        1.0
    } else {
        frame_px as f32 / window_pt as f32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_to_screen_adds_origin() {
        let origin = Point { x: 100, y: 50 };
        let local = Point { x: 20, y: 30 };
        assert_eq!(window_to_screen(origin, local), Point { x: 120, y: 80 });
    }

    #[test]
    fn rect_center_of_even_size() {
        let top_left = Point { x: 0, y: 0 };
        assert_eq!(rect_center(top_left, (100, 50)), Point { x: 50, y: 25 });
    }

    #[test]
    fn rect_center_with_offset_top_left() {
        let top_left = Point { x: 10, y: 20 };
        assert_eq!(rect_center(top_left, (10, 10)), Point { x: 15, y: 25 });
    }

    #[test]
    fn scale_is_one_on_non_retina() {
        let s = frame_to_point_scale(1280, 1280);
        assert!((s - 1.0).abs() < f32::EPSILON);
    }

    #[test]
    fn scale_is_two_on_retina_capture() {
        let s = frame_to_point_scale(2560, 1280);
        assert!((s - 2.0).abs() < f32::EPSILON);
    }

    #[test]
    fn scale_defensive_defaults_to_one() {
        assert!((frame_to_point_scale(0, 1280) - 1.0).abs() < f32::EPSILON);
        assert!((frame_to_point_scale(2560, 0) - 1.0).abs() < f32::EPSILON);
        assert!((frame_to_point_scale(100, 1280) - 1.0).abs() < f32::EPSILON);
    }
}