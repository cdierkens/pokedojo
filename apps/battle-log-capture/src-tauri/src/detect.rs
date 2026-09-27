use image::imageops::{resize, FilterType};
use image::{DynamicImage, GrayImage, RgbaImage};
use imageproc::template_matching::{match_template, MatchTemplateMethod};

/// A located template match within a captured frame, in frame-local pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Match {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
    pub score: f32,
}

fn to_gray(img: &RgbaImage) -> GrayImage {
    DynamicImage::ImageRgba8(img.clone()).to_luma8()
}

/// Locate `template` inside `frame` using squared-difference template matching.
/// The template is resized by `scale` first (scale-aware matching). Returns the
/// best (lowest-error) match and its dimensions, or `None` if the scaled
/// template is larger than the frame.
pub fn find_button(frame: &RgbaImage, template: &RgbaImage, scale: f32) -> Option<Match> {
    let frame_gray = to_gray(frame);
    let template_gray = to_gray(template);

    let tw = (template.width() as f32 * scale).round().max(1.0) as u32;
    let th = (template.height() as f32 * scale).round().max(1.0) as u32;
    if tw > frame.width() || th > frame.height() {
        return None;
    }
    let template_scaled = resize(&template_gray, tw, th, FilterType::Triangle);

    let result = match_template(&frame_gray, &template_scaled, MatchTemplateMethod::SumOfSquaredErrors);

    let mut best: Option<Match> = None;
    for (x, y, pixel) in result.enumerate_pixels() {
        let score = pixel.0[0];
        if best.is_none() || score < best.unwrap().score {
            best = Some(Match { x, y, width: tw, height: th, score });
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use image::Rgba;

    use super::*;

    fn blank(w: u32, h: u32, val: u8) -> RgbaImage {
        RgbaImage::from_pixel(w, h, Rgba([val, val, val, 255]))
    }

    fn stamp(img: &mut RgbaImage, x: u32, y: u32, w: u32, h: u32, val: u8) {
        for py in y..(y + h) {
            for px in x..(x + w) {
                img.put_pixel(px, py, Rgba([val, val, val, 255]));
            }
        }
    }

    #[test]
    fn finds_template_at_native_scale() {
        let mut frame = blank(100, 100, 255);
        stamp(&mut frame, 30, 40, 20, 10, 0);
        let template = blank(20, 10, 0);
        let m = find_button(&frame, &template, 1.0).expect("match");
        assert_eq!((m.x, m.y), (30, 40));
        assert_eq!((m.width, m.height), (20, 10));
    }

    #[test]
    fn finds_template_at_double_scale() {
        let mut frame = blank(200, 200, 255);
        stamp(&mut frame, 60, 80, 40, 20, 0);
        let template = blank(20, 10, 0);
        let m = find_button(&frame, &template, 2.0).expect("match");
        assert_eq!((m.x, m.y), (60, 80));
        assert_eq!((m.width, m.height), (40, 20));
    }

    #[test]
    fn returns_none_when_template_larger_than_frame() {
        let frame = blank(10, 10, 255);
        let template = blank(50, 50, 0);
        assert!(find_button(&frame, &template, 1.0).is_none());
    }
}