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
}