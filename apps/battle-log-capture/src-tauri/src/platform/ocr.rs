//! Text recognition for the capture engine.
//!
//! On macOS this is backed by the Vision framework (VNRecognizeTextRequest).
//! On every other platform it is a no-op stub that never matches, so the
//! engine compiles everywhere while only doing real work on macOS.

#[cfg(target_os = "macos")]
use std::io::Cursor;

#[cfg(target_os = "macos")]
use image::{ImageFormat, RgbaImage};
#[cfg(target_os = "macos")]
use objc2::runtime::AnyObject;
#[cfg(target_os = "macos")]
use objc2::AnyThread;
#[cfg(target_os = "macos")]
use objc2_foundation::{NSArray, NSData, NSDictionary};
#[cfg(target_os = "macos")]
use objc2_vision::{
    VNImageOption, VNImageRequestHandler, VNRecognizeTextRequest, VNRequest,
    VNRequestTextRecognitionLevel,
};

use crate::ports::{Frame, TextMatch, TextRecognizer};

/// Text recognizer backed by macOS Vision. On non-macOS platforms this
/// reports no matches.
pub struct VisionTextRecognizer;

#[cfg(target_os = "macos")]
impl TextRecognizer for VisionTextRecognizer {
    fn find_text(&self, frame: &Frame, needles: &[String]) -> Vec<TextMatch> {
        // Encode the raw RGBA frame as PNG so Vision can decode it.
        let Some(rgba) = RgbaImage::from_raw(frame.width, frame.height, frame.rgba.clone()) else {
            return Vec::new();
        };
        let mut png = Vec::new();
        if rgba.write_to(&mut Cursor::new(&mut png), ImageFormat::Png).is_err() {
            return Vec::new();
        }

        let data = NSData::with_bytes(&png);
        let options = NSDictionary::<VNImageOption, AnyObject>::new();
        let handler = VNImageRequestHandler::initWithData_options(VNImageRequestHandler::alloc(), &data, &options);

        let request = VNRecognizeTextRequest::new();
        request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
        request.setUsesLanguageCorrection(false);

        let requests = NSArray::<VNRequest>::from_slice(&[&*request]);
        if handler.performRequests_error(&requests).is_err() {
            return Vec::new();
        }
        let Some(results) = request.results() else {
            return Vec::new();
        };

        let normalized_needles: Vec<String> = needles.iter().map(|n| normalize(n)).collect();
        let fw = frame.width as f32;
        let fh = frame.height as f32;
        let mut matches = Vec::new();

        for observation in results.iter() {
            let Some(top) = observation.topCandidates(1).iter().next() else {
                continue;
            };
            let text = top.string().to_string();
            let norm = normalize(&text);
            if !normalized_needles.iter().any(|n| norm.contains(n.as_str()) || n.contains(norm.as_str())) {
                continue;
            }
            // Bounding box is normalized with a bottom-left origin.
            let rect = unsafe { observation.boundingBox() };
            let w = (rect.size.width as f32 * fw).round().max(0.0) as u32;
            let h = (rect.size.height as f32 * fh).round().max(0.0) as u32;
            if w == 0 || h == 0 {
                continue;
            }
            let x = (rect.origin.x as f32 * fw).round().max(0.0) as u32;
            let y = ((1.0 - rect.origin.y as f32 - rect.size.height as f32) * fh).round().max(0.0) as u32;
            matches.push(TextMatch { text, x, y, width: w, height: h });
        }

        matches
    }
}

#[cfg(not(target_os = "macos"))]
impl TextRecognizer for VisionTextRecognizer {
    fn find_text(&self, _frame: &Frame, _needles: &[String]) -> Vec<TextMatch> {
        Vec::new()
    }
}

/// Trim surrounding whitespace and lowercase, so matching is case-insensitive
/// (PTCG Live uses mixed casing across locales).
#[cfg(target_os = "macos")]
fn normalize(s: &str) -> String {
    s.trim().to_lowercase()
}