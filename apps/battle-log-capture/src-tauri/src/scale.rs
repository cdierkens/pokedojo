/// A 2D size in pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Size {
    pub width: u32,
    pub height: u32,
}

/// Uniform scale factor mapping a reference-resolution coordinate space to a
/// captured-resolution space. Uses the width ratio; returns 1.0 when the
/// reference width is zero.
pub fn compute_scale(reference: Size, captured: Size) -> f32 {
    if reference.width == 0 {
        1.0
    } else {
        captured.width as f32 / reference.width as f32
    }
}

/// Scale a point by `scale`, rounding to the nearest integer.
pub fn scale_point(p: (i32, i32), scale: f32) -> (i32, i32) {
    (
        (p.0 as f32 * scale).round() as i32,
        (p.1 as f32 * scale).round() as i32,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_scale() {
        let s = compute_scale(Size { width: 1920, height: 1080 }, Size { width: 1920, height: 1080 });
        assert!((s - 1.0).abs() < f32::EPSILON);
    }

    #[test]
    fn double_scale() {
        let s = compute_scale(Size { width: 960, height: 540 }, Size { width: 1920, height: 1080 });
        assert!((s - 2.0).abs() < f32::EPSILON);
        assert_eq!(scale_point((10, 20), s), (20, 40));
    }

    #[test]
    fn zero_reference_width_defaults_to_one() {
        let s = compute_scale(Size { width: 0, height: 0 }, Size { width: 1920, height: 1080 });
        assert!((s - 1.0).abs() < f32::EPSILON);
    }
}