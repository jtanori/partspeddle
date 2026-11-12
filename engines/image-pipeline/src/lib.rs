//! Image derivation rules for the PartsPeddle pipeline (Issue #5).
//!
//! All pixel work is CPU-bound and therefore must not run on the async
//! reactor — `main.rs` hands each decode/resize to `spawn_blocking`.

use image::{DynamicImage, ImageFormat};
use std::io::Cursor;

/// Thumbnail target from the acceptance criteria.
pub const THUMBNAIL_MAX_EDGE: u32 = 300;

/// Mirror of the TypeScript `RENDITIONS` table in
/// `services/image-service/src/lib/derive.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RenditionSpec {
    pub name: &'static str,
    pub max_width: u32,
    pub max_height: u32,
    pub quality: u8,
}

pub const RENDITIONS: &[RenditionSpec] = &[
    RenditionSpec { name: "thumb", max_width: 300, max_height: 300, quality: 80 },
    RenditionSpec { name: "card", max_width: 800, max_height: 800, quality: 82 },
    RenditionSpec { name: "full", max_width: 2048, max_height: 2048, quality: 85 },
];

pub const MAX_UPLOAD_BYTES: usize = 15 * 1024 * 1024;
pub const MAX_PHOTOS_PER_UPLOAD: usize = 10;

#[derive(Debug)]
pub struct RenderedRendition {
    pub name: &'static str,
    pub width: u32,
    pub height: u32,
    pub bytes: Vec<u8>,
}

/// Sniffs the image format from magic bytes — never trust the Content-Type.
pub fn detect_format(bytes: &[u8]) -> Option<ImageFormat> {
    if bytes.len() < 12 {
        return None;
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some(ImageFormat::Jpeg);
    }
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some(ImageFormat::Png);
    }
    if bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        return Some(ImageFormat::WebP);
    }
    None
}

#[derive(Debug)]
pub enum ImageError {
    Unsupported,
    Empty,
    TooLarge,
    Decode(String),
    Encode(String),
}

impl std::fmt::Display for ImageError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ImageError::Unsupported => write!(f, "Only JPEG, PNG and WebP images are accepted"),
            ImageError::Empty => write!(f, "Uploaded file is empty"),
            ImageError::TooLarge => write!(f, "Photo exceeds the 15 MB limit"),
            ImageError::Decode(e) => write!(f, "Could not decode image: {e}"),
            ImageError::Encode(e) => write!(f, "Could not encode image: {e}"),
        }
    }
}

impl std::error::Error for ImageError {}

/// Decodes `bytes` and renders every rendition.
///
/// This is the CPU-bound hot path; call it from `spawn_blocking`.
pub fn render_renditions(bytes: &[u8]) -> Result<Vec<RenderedRendition>, ImageError> {
    if bytes.is_empty() {
        return Err(ImageError::Empty);
    }
    if bytes.len() > MAX_UPLOAD_BYTES {
        return Err(ImageError::TooLarge);
    }
    if detect_format(bytes).is_none() {
        return Err(ImageError::Unsupported);
    }

    let img = image::load_from_memory(bytes).map_err(|e| ImageError::Decode(e.to_string()))?;

    let mut out = Vec::with_capacity(RENDITIONS.len());
    for spec in RENDITIONS {
        let resized = resize_to_fit(&img, spec.max_width, spec.max_height);
        let mut buf = Cursor::new(Vec::new());

        // JPEG has no alpha channel; flatten first or encoding fails.
        let rgb = resized.to_rgb8();
        DynamicImage::ImageRgb8(rgb)
            .write_to(&mut buf, ImageFormat::Jpeg)
            .map_err(|e| ImageError::Encode(e.to_string()))?;

        out.push(RenderedRendition {
            name: spec.name,
            width: resized.width(),
            height: resized.height(),
            bytes: buf.into_inner(),
        });
    }

    Ok(out)
}

/// Fits an image inside a box without upscaling (mirrors TS `fitInside`).
pub fn resize_to_fit(img: &DynamicImage, max_width: u32, max_height: u32) -> DynamicImage {
    let (w, h) = (img.width(), img.height());
    if w <= max_width && h <= max_height {
        return img.clone();
    }

    let scale = (max_width as f64 / w as f64).min(max_height as f64 / h as f64);
    let new_w = ((w as f64 * scale).round() as u32).max(1);
    let new_h = ((h as f64 * scale).round() as u32).max(1);

    img.resize_exact(new_w, new_h, image::imageops::FilterType::Lanczos3)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Builds a solid-colour PNG in memory.
    fn sample_png(width: u32, height: u32) -> Vec<u8> {
        let img = image::RgbImage::from_pixel(width, height, image::Rgb([120, 120, 120]));
        let mut buf = Cursor::new(Vec::new());
        DynamicImage::ImageRgb8(img)
            .write_to(&mut buf, ImageFormat::Png)
            .unwrap();
        buf.into_inner()
    }

    /// Acceptance: a 300px thumbnail per image.
    #[test]
    fn renders_all_renditions() {
        let png = sample_png(4000, 3000);
        let out = render_renditions(&png).unwrap();

        assert_eq!(out.len(), RENDITIONS.len());
        let thumb = out.iter().find(|r| r.name == "thumb").unwrap();
        assert_eq!((thumb.width, thumb.height), (300, 225));
        assert!(!thumb.bytes.is_empty());
    }

    #[test]
    fn does_not_upscale_small_images() {
        let png = sample_png(200, 150);
        let out = render_renditions(&png).unwrap();
        let thumb = out.iter().find(|r| r.name == "thumb").unwrap();
        assert_eq!((thumb.width, thumb.height), (200, 150));
    }

    #[test]
    fn preserves_portrait_aspect_ratio() {
        let png = sample_png(3000, 4000);
        let out = render_renditions(&png).unwrap();
        let thumb = out.iter().find(|r| r.name == "thumb").unwrap();
        assert_eq!((thumb.width, thumb.height), (225, 300));
    }

    #[test]
    fn sniffs_formats_from_magic_bytes() {
        assert_eq!(detect_format(&[0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0, 0, 0, 0, 0]), Some(ImageFormat::Jpeg));
        assert_eq!(detect_format(b"\x89PNG\r\n\x1a\n0000"), Some(ImageFormat::Png));
        assert_eq!(detect_format(b"RIFF0000WEBP"), Some(ImageFormat::WebP));
        assert_eq!(detect_format(b"%PDF-1.7......"), None);
    }

    #[test]
    fn rejects_empty_and_unsupported_payloads() {
        assert!(matches!(render_renditions(&[]), Err(ImageError::Empty)));
        assert!(matches!(
            render_renditions(b"%PDF-1.7............"),
            Err(ImageError::Unsupported)
        ));
    }
}
