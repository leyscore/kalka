// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Masks for browsers. On the canvas a mask cuts the layers after it; CSS only cuts a layer by a picture. So
//! each layer a mask covers gets one of the mask, placed where the mask is, and the mask no longer shows.
use crate::links::base64;
use crate::picture::{Bitmap, write_picture};
use crate::{Format, Studio};
use kalka_canvas::{LAYER, mask_of, open_board};
use kalka_doc::{Doc, Id};
use kalka_style::props;
use std::collections::HashMap;
use std::fmt::Write;

/// Pixels for each point of the page: sharp on most screens.
const SHARP: f32 = 2.0;

/// Whether a layer holds a mask.
pub(crate) fn holds_mask(d: &Doc, id: Id) -> bool {
    d.layers(id).any(|k| mask_of(d, k).is_some())
}

/// Where a layer is on its artboard: its box before it is turned, and what turns it, `[a, b, c, d, e, f]`.
struct Place {
    rect: [f32; 4],
    m: [f32; 6],
}

impl Studio {
    /// Has the layers of `ids` cut by their masks as a browser does it. The styles hold the pictures: a page
    /// opened from a disk is refused those in files.
    pub fn cut(&self, d: &mut Doc, ids: &[Id]) {
        let homes: Vec<Id> = ids.iter().flat_map(|i| d.walk(*i)).filter(|i| d.is_layer(*i) && holds_mask(d, *i)).collect();
        for home in homes {
            let Some(board) = d.artboard_of(home) else { continue };
            let places = self.places(d, board);
            let (x, y) = d.place(board);
            let kids: Vec<Id> = d.layers(home).collect();
            let masks: Vec<(usize, &str)> = kids.iter().enumerate().filter_map(|(i, k)| Some((i, mask_of(d, *k)?))).collect();
            // The pictures first: none is taken of a layer changed here.
            let taken: Vec<_> = masks.iter().map(|(i, how)| self.shoot(d, &[kids[*i]], SHARP, 4096.0, None).ok().map(|t| (alpha_only(&t.picture, how), t.area))).collect();
            let own = !d.is_editing();
            if own {
                d.begin("Masks")
            }
            for (n, ((from, _), taken)) in masks.iter().zip(taken).enumerate() {
                let mask = kids[*from];
                props::set(d, mask, [("isMask", None), ("maskType", None)]);
                // One that does not show cuts nothing.
                let Some((picture, area)) = taken.filter(|_| places.contains_key(&mask)) else { continue };
                d.set_style(mask, "visibility", "hidden");
                let Ok(png) = write_picture(&picture, Format::Png, SHARP) else { continue };
                let png = format!("data:image/png;base64,{}", base64(&png));
                let area = [area[0] - x, area[1] - y, area[2], area[3]];
                let to = masks.get(n + 1).map_or(kids.len(), |m| m.0);
                for k in &kids[from + 1..to] {
                    let Some(p) = places.get(k) else { continue };
                    let (picture, at) = if p.m[..4] == [1.0, 0.0, 0.0, 1.0] {
                        (png.clone(), [area[0] - p.m[4], area[1] - p.m[5], area[2], area[3]])
                    } else {
                        // What turns the layer turns its mask: this one is turned back.
                        let Some((svg, at)) = turned_back(&png, area, &p.m) else { continue };
                        (format!("data:image/svg+xml;base64,{}", base64(svg.as_bytes())), at)
                    };
                    let px = kalka_doc::px_text;
                    d.set_styles(*k, &[
                        ("mask-image", format!("url(\"{picture}\")")),
                        ("mask-size", format!("{} {}", px(at[2]), px(at[3]))),
                        ("mask-position", format!("{} {}", px(at[0] - p.rect[0]), px(at[1] - p.rect[1]))),
                        ("mask-repeat", "no-repeat".into()),
                        ("mask-origin", "border-box".into()),
                        ("mask-clip", "no-clip".into()),
                    ])
                }
            }
            if own {
                d.commit()
            }
        }
    }
    fn places(&self, d: &Doc, board: Id) -> HashMap<Id, Place> {
        let page = open_board(&self.0, d, board, "");
        let mut out = HashMap::new();
        for b in page.boxes().filter(|b| matches!(b.kind, moteur::Kind::Element)) {
            if let Some(id) = page.attr(b.node, LAYER).and_then(|v| v.parse().ok()) {
                let m = &b.matrix;
                out.entry(id).or_insert(Place { rect: [b.rect[0], b.rect[1], b.rect[2], b.rect[3]], m: [m[0], m[3], m[1], m[4], m[2], m[5]] });
            }
        }
        out
    }
}

/// A picture of which only the alpha counts, whatever the mask goes by.
fn alpha_only(b: &Bitmap, how: &str) -> Bitmap {
    let most = b.pixels.chunks_exact(4).map(|p| p[3]).max().unwrap_or(0);
    let alpha = |p: &[u8]| match how {
        // The colours have their alpha in them.
        "luminance" => (0.2126 * f32::from(p[0]) + 0.7152 * f32::from(p[1]) + 0.0722 * f32::from(p[2])).round() as u8,
        // Shapes are full, however faint they are, and a box without a paint is one too.
        "outline" if most == 0 => 255,
        "outline" => (u32::from(p[3]) * 255 / u32::from(most)) as u8,
        _ => p[3],
    };
    Bitmap { w: b.w, h: b.h, pixels: b.pixels.chunks_exact(4).flat_map(|p| [0, 0, 0, alpha(p)]).collect() }
}

/// A picture at `area` of the artboard, seen from a layer that `m` turns: a drawing, and its place there.
fn turned_back(png: &str, area: [f32; 4], m: &[f32; 6]) -> Option<(String, [f32; 4])> {
    let [a, b, c, d, e, f] = *m;
    let k = a * d - b * c;
    if !k.is_finite() || k.abs() < 1e-6 {
        return None;
    }
    let back = [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k];
    let [x, y, w, h] = area;
    let corners = [(x, y), (x + w, y), (x, y + h), (x + w, y + h)].map(|(x, y)| (back[0] * x + back[2] * y + back[4], back[1] * x + back[3] * y + back[5]));
    let least = |v: [f32; 4]| v.into_iter().fold(f32::MAX, f32::min);
    let most = |v: [f32; 4]| v.into_iter().fold(f32::MIN, f32::max);
    let (xs, ys) = (corners.map(|c| c.0), corners.map(|c| c.1));
    let at = [least(xs), least(ys), most(xs) - least(xs), most(ys) - least(ys)];
    let mut svg = String::new();
    let _ = write!(
        svg,
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{2}\" height=\"{3}\" viewBox=\"{0} {1} {2} {3}\"><image href=\"{4}\" x=\"{x}\" y=\"{y}\" width=\"{w}\" height=\"{h}\" transform=\"matrix({5})\"/></svg>",
        at[0],
        at[1],
        at[2],
        at[3],
        png,
        back.map(|v| v.to_string()).join(" ")
    );
    Some((svg, at))
}
