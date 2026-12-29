// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! PNG, JPG and WebP files from pixels.
use crate::{Failed, Format};
use image::ExtendedColorType::{Rgb8, Rgba8};
use image::ImageEncoder;
use image::codecs::{jpeg::JpegEncoder, png, webp::WebPEncoder};

/// Red, green, blue and alpha, a byte each, the colours multiplied by the alpha, as the engine gives them.
#[derive(Clone, Debug, PartialEq)]
pub struct Bitmap {
    pub w: u32,
    pub h: u32,
    pub pixels: Vec<u8>,
}

impl Bitmap {
    /// The edges of what shows: first column and row, and the ones after the last. `None` when nothing does.
    pub(crate) fn inked(&self) -> Option<[u32; 4]> {
        let row = self.w as usize * 4;
        if row == 0 {
            return None;
        }
        let shows = |r: &&[u8]| r.iter().any(|v| *v != 0);
        let rows = || self.pixels.chunks_exact(row);
        let top = rows().position(|r| shows(&r))?;
        let end = self.h as usize - rows().rev().position(|r| shows(&r))?;
        let (mut left, mut right) = (self.w as usize, 0);
        for r in rows().take(end).skip(top) {
            let mut a = r.chunks_exact(4).map(|p| p[3] != 0);
            left = a.clone().take(left).position(|v| v).unwrap_or(left);
            right = a.rposition(|v| v).map_or(right, |v| right.max(v + 1))
        }
        (left < right).then_some([left as u32, top as u32, right as u32, end as u32])
    }
    pub(crate) fn cut(&self, [x0, y0, x1, y1]: [u32; 4]) -> Bitmap {
        let row = self.w as usize * 4;
        let pixels = (y0 as usize..y1 as usize).flat_map(|y| &self.pixels[y * row + x0 as usize * 4..y * row + x1 as usize * 4]).copied().collect();
        Bitmap { w: x1 - x0, h: y1 - y0, pixels }
    }
    /// The colours apart from the alpha, as files keep them.
    pub fn straight(&self) -> Vec<u8> {
        let mut out = self.pixels.clone();
        for p in out.chunks_exact_mut(4).filter(|p| p[3] != 255 && p[3] != 0) {
            let a = u32::from(p[3]);
            for v in &mut p[..3] {
                *v = ((u32::from(*v) * 255 + a / 2) / a).min(255) as u8
            }
        }
        out
    }
}

/// A picture as the file of a format. `scale` is how many pixels a point of the page has: programs that read
/// it show the picture at the size of the layer.
pub fn write_picture(b: &Bitmap, format: Format, scale: f32) -> Result<Vec<u8>, Failed> {
    let mut out = vec![];
    let done = match format {
        Format::Jpg => {
            // What is see-through shows white.
            let rgb: Vec<u8> = b.pixels.chunks_exact(4).flat_map(|p| [0, 1, 2].map(|i| p[i].saturating_add(255 - p[3]))).collect();
            let mut e = JpegEncoder::new_with_quality(&mut out, 90);
            let dense = (scale * 72.0).round().clamp(1.0, 65535.0) as u16;
            e.set_pixel_density(image::codecs::jpeg::PixelDensity::dpi(dense));
            e.write_image(&rgb, b.w, b.h, Rgb8)
        }
        Format::Webp => WebPEncoder::new_lossless(&mut out).write_image(&b.straight(), b.w, b.h, Rgba8),
        _ => {
            let done = png::PngEncoder::new_with_quality(&mut out, png::CompressionType::Default, png::FilterType::Adaptive).write_image(&b.straight(), b.w, b.h, Rgba8);
            // After the signature and the first block: the colours are those of screens, and the size in
            // pixels a metre at 72 points an inch.
            let dense = ((scale * 72.0 / 0.0254).round() as u32).to_be_bytes();
            let mut said = chunk(b"sRGB", &[0]);
            said.extend(chunk(b"pHYs", &[&dense[..], &dense, &[1]].concat()));
            if out.len() > 33 {
                out.splice(33..33, said);
            }
            done
        }
    };
    done.map(|_| out).map_err(|_| Failed("This picture is too large for its format."))
}

fn chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
    let mut out = (data.len() as u32).to_be_bytes().to_vec();
    out.extend(kind);
    out.extend(data);
    // The sum of PNG, a bit at a time: these blocks are a few bytes.
    let sum = out[4..].iter().fold(u32::MAX, |c, b| (0..8).fold(c ^ u32::from(*b), |c, _| if c & 1 == 1 { c >> 1 ^ 0xEDB8_8320 } else { c >> 1 }));
    out.extend((!sum).to_be_bytes());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_comes_back() {
        // Half red, clear, white, black.
        let b = Bitmap { w: 2, h: 2, pixels: vec![128, 0, 0, 128, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 255] };
        for f in [Format::Png, Format::Webp] {
            let back = image::load_from_memory(&write_picture(&b, f, 2.0).unwrap()).unwrap().to_rgba8();
            assert_eq!(back.into_raw(), [255, 0, 0, 128, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 255])
        }
        let jpg = image::load_from_memory(&write_picture(&Bitmap { w: 8, h: 8, pixels: vec![0; 256] }, Format::Jpg, 1.0).unwrap()).unwrap().to_rgb8();
        assert!(jpg.into_raw().iter().all(|v| *v > 250));
        assert_eq!(chunk(b"IEND", &[])[8..], [0xAE, 0x42, 0x60, 0x82])
    }
    #[test]
    fn empty_edges_are_found() {
        let mut b = Bitmap { w: 5, h: 4, pixels: vec![0; 80] };
        assert_eq!(b.inked(), None);
        b.pixels[(5 + 3) * 4 + 3] = 9;
        b.pixels[(10 + 1) * 4 + 3] = 9;
        assert_eq!(b.inked(), Some([1, 1, 4, 3]));
        assert_eq!((b.cut([1, 1, 4, 3]).w, b.cut([1, 1, 4, 3]).pixels[11]), (3, 9))
    }
}
