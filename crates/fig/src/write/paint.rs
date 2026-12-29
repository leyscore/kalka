// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Fills, strokes and effects as Figma's paints.
use super::Writer;
use super::rec::{Rec, V, rec};
use super::seen::*;
use kalka_doc::{Id, name};
use kalka_export::ground::{self, Paint};
use kalka_export::{Bitmap, Format, write_picture};
use kalka_files::sha1_hex;
use kalka_style::value::{call, calls, list, px, words};
use kalka_style::{Align, Blend, Cap, Effect, EffectKind, Fill, Join, Kind, Rgba, Scale, props};
use kalka_vector::{Matrix, pt};
use serde_json::Value;
use std::collections::HashSet;
use std::sync::mpsc::{SyncSender, sync_channel};
use std::sync::{Arc, Mutex};
use kalka_here::thread::JoinHandle;

pub fn color(c: Rgba) -> Rec {
    rec! { "r": c.r, "g": c.g, "b": c.b, "a": c.a }
}
pub fn matrix(m: Matrix) -> Rec {
    rec! { "m00": m.a, "m01": m.c, "m02": m.e, "m10": m.b, "m11": m.d, "m12": m.f }
}
pub fn vector(x: f64, y: f64) -> Rec {
    rec! { "x": x, "y": y }
}
pub fn blend(b: Blend) -> String {
    b.css().to_ascii_uppercase().replace('-', "_")
}

/// A picture as the archive has it.
#[derive(Clone)]
pub struct Picture {
    pub sha: String,
    pub w: u32,
    pub h: u32,
}
impl Picture {
    fn rec(&self) -> Rec {
        rec! { "hash": V::Bytes(bytes_of(&self.sha)), "name": "" }
    }
}
pub fn bytes_of(hex: &str) -> Vec<u8> {
    (0..hex.len() / 2).filter_map(|i| u8::from_str_radix(hex.get(i * 2..i * 2 + 2)?, 16).ok()).collect()
}

/// Something to make a picture file of.
enum Shot {
    Pixels(Bitmap),
    /// An SVG, to paint `scale` times as large as its box.
    Drawing { svg: Vec<u8>, size: [f64; 2], fit: String, scale: f64 },
}
impl Shot {
    fn file(self) -> Option<Vec<u8>> {
        let b = match self {
            Shot::Pixels(b) => b,
            Shot::Drawing { svg, size: [w, h], fit, scale } => {
                let engine = moteur::Engine::new(move |_| Some(svg.clone()));
                let html = format!("<body style=\"margin: 0\"><img src=\"{}drawing.svg\" style=\"display: block; width: {w}px; height: {h}px; object-fit: {fit}\">", kalka_canvas::BASE);
                let page = moteur::Page::open(&engine, &html, kalka_canvas::BASE, w as f32, h as f32);
                let (pw, ph) = pixels(w, h, scale);
                let mut px = vec![0; pw as usize * ph as usize * 4];
                page.paint_node(page.query("img")?, 0, 0, pw, ph, scale as f32, &mut px);
                Bitmap { w: pw, h: ph, pixels: px }
            }
        };
        write_picture(&b, Format::Png, 1.0).ok()
    }
}
fn pixels(w: f64, h: f64, scale: f64) -> (u32, u32) {
    ((w * scale).ceil().max(1.0) as u32, (h * scale).ceil().max(1.0) as u32)
}
/// How many pixels a point gets: two, less for what is very large.
fn scale(w: f64, h: f64) -> f64 {
    2f64.min(4096.0 / w.max(h)).min((8_000_000.0 / (w * h)).sqrt())
}

/// Pictures on their way to files, on other threads: it takes longer than all the rest.
#[derive(Default)]
pub struct Shots {
    known: HashSet<String>,
    send: Option<SyncSender<(String, Shot)>>,
    work: Vec<JoinHandle<Vec<(String, Vec<u8>)>>>,
}
impl Shots {
    fn add(&mut self, name: &str, shot: impl FnOnce() -> Shot) {
        if !self.known.insert(name.into()) {
            return;
        }
        let send = self.send.get_or_insert_with(|| {
            // A few wait at most: each can be tens of megabytes.
            let (send, get) = sync_channel::<(String, Shot)>(2);
            let get = Arc::new(Mutex::new(get));
            let n = kalka_here::thread::available_parallelism().map_or(2, |n| n.get().clamp(1, 8));
            let work = || {
                let get = get.clone();
                kalka_here::thread::Builder::new().stack_size(moteur::STACK).spawn(move || {
                    let next = || get.lock().ok()?.recv().ok();
                    std::iter::from_fn(next).filter_map(|(name, s)| Some((name, s.file()?))).collect()
                })
            };
            self.work = (0..n).filter_map(|_| work().ok()).collect();
            send
        });
        let _ = send.send((name.into(), shot()));
    }
    /// The files, by the names the pictures had.
    pub fn done(&mut self) -> Vec<(String, Vec<u8>)> {
        self.send = None;
        self.work.drain(..).filter_map(|w| w.join().ok()).flatten().collect()
    }
}

/// A gradient's own space, told by where its middle line starts and its two axes, over a box of `w` by `h`: a
/// paint keeps the way from a box of 1 by 1 to there.
fn space(from: [f64; 2], along: [f64; 2], across: [f64; 2], w: f64, h: f64) -> Matrix {
    let g = Matrix { a: along[0], b: along[1], c: across[0], d: across[1], e: from[0] - across[0] / 2.0, f: from[1] - across[1] / 2.0 };
    g.back().unwrap_or(Matrix::SAME) * Matrix::scale(w, h)
}

/// A paint of a drawing or of a background; `on` leads from its place to that of the box.
pub fn paint(p: &Paint, on: Matrix, w: f64, h: f64) -> Option<Rec> {
    let point = |p: [f32; 2]| on.on(pt(p[0], p[1]));
    let stops = |s: &[ground::Stop]| s.iter().map(|(at, c)| rec! { "color": color(*c), "position": *at }).collect::<Vec<_>>();
    let (kind, stops, m) = match p {
        Paint::Color(c) => return Some(solid(*c)),
        Paint::Image(_) => return None,
        Paint::Linear { from, to, stops: s } => {
            let (a, b) = (point(*from), point(*to));
            let long = b - a;
            ("GRADIENT_LINEAR", stops(s), space([a.x, a.y], [long.x, long.y], [-long.y, long.x], w, h))
        }
        Paint::Radial { at, radii, stops: s } => {
            let (c, x, y) = (point(*at), on.bend(pt(radii[0], 0.0)), on.bend(pt(0.0, radii[1])));
            ("GRADIENT_RADIAL", stops(s), space([c.x - x.x, c.y - x.y], [x.x * 2.0, x.y * 2.0], [y.x * 2.0, y.y * 2.0], w, h))
        }
    };
    Some(rec! { "type": kind, "opacity": 1.0, "visible": true, "blendMode": "NORMAL", "stops": stops, "transform": matrix(m) })
}
pub fn solid(c: Rgba) -> Rec {
    rec! { "type": "SOLID", "color": color(c.opaque()), "opacity": c.a, "visible": true, "blendMode": "NORMAL" }
}

/// A gradient of CSS over a box; `None` when it cannot be read.
fn gradient(v: &str, w: f64, h: f64) -> Option<Rec> {
    let (name, inside) = call(v)?;
    if name == "conic-gradient" {
        return conic(inside, w, h);
    }
    let mut p = ground::gradient(v, [0.0, 0.0, w as f32, h as f32])?;
    // What fades is cut in many stops for the files that mix colours another way than CSS and Figma do.
    if let (Paint::Linear { stops, .. } | Paint::Radial { stops, .. }, Some(f)) = (&mut p, Fill::of_css(v))
        && let (Some(a), Some(b)) = (f.stops.first(), f.stops.last())
        && !name.starts_with("repeating")
        && a.at == 0.0
        && b.at == 1.0
        && f.stops.len() < stops.len()
        && !list(inside).skip(1).any(|s| words(s).skip(1).any(|w| w.ends_with("px")))
        && !inside.contains("ok")
    {
        *stops = f.stops.iter().map(|s| (s.at, s.color)).collect()
    }
    paint(&p, Matrix::SAME, w, h)
}
fn conic(inside: &str, w: f64, h: f64) -> Option<Rec> {
    let mut args: Vec<&str> = list(inside).collect();
    let (mut from, mut at) = (0.0f64, [w / 2.0, h / 2.0]);
    if args.first().is_some_and(|a| ground::color(words(a).next().unwrap_or("")).is_none()) {
        let head = args.remove(0);
        let (turn, place) = head.split_once("at ").unwrap_or((head, ""));
        let mut turn = words(turn);
        match turn.next() {
            None => {}
            Some("from") => from = ground::angle(turn.next()?)?.into(),
            Some(_) => return None,
        }
        if !place.is_empty() {
            at = ground::place(place.trim(), [w as f32, h as f32])?.map(f64::from)
        }
    }
    // Its stops are those of a line as long as the turn has degrees.
    let line = format!("linear-gradient(90deg, {})", args.join(", ").replace("deg", "px"));
    let Paint::Linear { stops, .. } = ground::gradient(&line, [0.0, 0.0, 360.0, 1.0])? else { return None };
    let (sin, cos) = from.sin_cos();
    let (x, y) = ([sin * w / 2.0, -cos * w / 2.0], [cos * h / 2.0, sin * h / 2.0]);
    let stops: Vec<Rec> = stops.iter().map(|(at, c)| rec! { "color": color(*c), "position": *at }).collect();
    let m = space([at[0] - x[0], at[1] - x[1]], x.map(|v| v * 2.0), y.map(|v| v * 2.0), w, h);
    Some(rec! { "type": "GRADIENT_ANGULAR", "opacity": 1.0, "visible": true, "blendMode": "NORMAL", "stops": stops, "transform": matrix(m) })
}

impl Writer<'_> {
    /// Takes a picture of the document in the archive. Figma knows PNG, JPEG and GIF: a WebP is written again.
    fn picture(&mut self, url: &str) -> Option<Picture> {
        if let Some(p) = self.known.get(url) {
            return p.clone();
        }
        let got = self.links.bytes(url).and_then(|(b, mime)| {
            if !matches!(mime, "image/png" | "image/jpeg" | "image/gif" | "image/webp") {
                return None;
            }
            let (w, h) = image::ImageReader::new(std::io::Cursor::new(&b)).with_guessed_format().ok()?.into_dimensions().ok()?;
            if mime != "image/webp" {
                return Some((b, w, h));
            }
            let mut out = std::io::Cursor::new(vec![]);
            image::load_from_memory(&b).ok()?.write_to(&mut out, image::ImageFormat::Png).ok()?;
            Some((out.into_inner(), w, h))
        });
        let got = got.map(|(b, w, h)| self.keep(b, w, h));
        self.known.insert(url.into(), got.clone());
        got
    }
    fn keep(&mut self, b: Vec<u8>, w: u32, h: u32) -> Picture {
        let sha = sha1_hex(&b);
        self.images.entry(sha.clone()).or_insert(b);
        Picture { sha, w, h }
    }
    /// A media the document keeps by its name alone, as the props write it.
    fn named(&self, stem: &str, ends: &[&str]) -> Option<String> {
        if stem.contains('/') {
            return Some(stem.into());
        }
        ends.iter().map(|e| format!("assets/{stem}.{e}")).find(|f| (self.read)(f).is_some()).map(|f| format!("{}{f}", kalka_canvas::BASE))
    }
    fn image_paint(&self, p: &Picture, mode: &str) -> Rec {
        rec! { "type": "IMAGE", "opacity": 1.0, "visible": true, "blendMode": "NORMAL", "image": p.rec(), "imageScaleMode": mode, "originalImageWidth": f64::from(p.w), "originalImageHeight": f64::from(p.h), "scale": 1.0 }
    }

    /// A layer as the engine paints it, for what Figma has no words for: a video's poster, a map, a drawing with
    /// filters. `None` when it is turned, or shows nothing.
    pub fn painted(&mut self, b: &Board, s: &Seen, alone: bool) -> Option<Rec> {
        if s.w < 0.5 || s.h < 0.5 || (s.m.b, s.m.c) != (0.0, 0.0) || s.m.a <= 0.0 || s.m.d <= 0.0 {
            return None;
        }
        let (w, h) = (s.w * s.m.a, s.h * s.m.d);
        let k = scale(w, h);
        let (pw, ph) = pixels(w, h, k);
        let mut px = vec![0; pw as usize * ph as usize * 4];
        let (x, y) = ((s.m.e * k).round() as i32, (s.m.f * k).round() as i32);
        let page = b.page_of(s);
        if alone {
            let i = page.boxes().position(|b| b.node == s.node)?;
            page.paint_box(i, x, y, pw, ph, k as f32, &mut px)
        } else {
            page.paint_node(s.node, x, y, pw, ph, k as f32, &mut px)
        }
        if px.iter().all(|v| *v == 0) {
            return None;
        }
        // Its name until its file is written: the hash of its pixels.
        let sha = sha1_hex(&px);
        self.shots.add(&sha, || Shot::Pixels(Bitmap { w: pw, h: ph, pixels: px }));
        Some(self.image_paint(&Picture { sha, w: pw, h: ph }, "FILL"))
    }

    /// An SVG shown as a picture: Figma has none, so it is painted.
    fn drawn(&mut self, url: &str, s: &Seen) -> Option<Rec> {
        let (svg, _) = self.links.bytes(url).filter(|b| b.1 == "image/svg+xml" && s.w >= 0.5 && s.h >= 0.5)?;
        let (fit, k) = (s.css.get(FIT), scale(s.w, s.h));
        let sha = sha1_hex(format!("{} {} {} {fit}", sha1_hex(&svg), s.w, s.h).as_bytes());
        let (w, h) = pixels(s.w, s.h, k);
        self.shots.add(&sha, || Shot::Drawing { svg, size: [s.w, s.h], fit: fit.into(), scale: k });
        Some(self.image_paint(&Picture { sha, w, h }, "FILL"))
    }

    /// A fill the app keeps beside the layer.
    fn fill(&mut self, f: &Fill, w: f64, h: f64) -> Option<Rec> {
        let mut r = match f.kind {
            Kind::Solid => {
                let mut r = solid(f.color.with_alpha(f.opacity));
                self.tie(&mut r, "colorVar", f.follows.as_deref());
                r
            }
            Kind::Image | Kind::Video => {
                let url = self.named(&f.image, &["png", "jpg", "jpeg", "gif", "webp"]).unwrap_or_default();
                let p = self.picture(&url);
                let mut r = p.as_ref().map(|p| self.image_paint(p, ["FILL", "FIT", "STRETCH", "TILE"][f.scale as usize])).unwrap_or_default();
                if let Some(t) = f.raw.get("imageTransform").filter(|_| f.scale == Scale::Crop) {
                    r.put("transform", matrix(matrix_of(t)))
                }
                if f.kind == Kind::Video {
                    let film = self.named(props::text_of(&f.raw, "videoHash"), &["mp4", "webm", "mov"]).and_then(|u| self.links.bytes(&u));
                    if let Some((b, _)) = film {
                        let film = self.keep(b, 0, 0);
                        r.put("type", "VIDEO");
                        r.put("video", rec! { "hash": V::Bytes(bytes_of(&film.sha)) })
                    }
                }
                if r.0.is_empty() {
                    return None;
                }
                if f.is_adjusted() {
                    let [exposure, contrast, vibrance, temperature, tint, highlights, shadows] = f.adjust;
                    r.put("paintFilter", rec! { "exposure": exposure, "contrast": contrast, "vibrance": vibrance, "temperature": temperature, "tint": tint, "highlights": highlights, "shadows": shadows })
                }
                r
            }
            Kind::Other => return None,
            _ => {
                let mut r = gradient(&Fill { opacity: 1.0, ..f.clone() }.layer_css()?, w, h)?;
                if f.kind == Kind::Diamond {
                    r.put("type", "GRADIENT_DIAMOND")
                }
                if let Some(t) = f.raw.get("gradientTransform") {
                    r.put("transform", matrix(matrix_of(t)))
                }
                r
            }
        };
        r.put("opacity", f.opacity);
        r.put("visible", f.shown);
        r.put("blendMode", blend(f.blend));
        Some(r)
    }

    /// What a box is painted with, the lowest first.
    pub fn grounds(&mut self, b: &Board, id: Id, s: &Seen) -> Vec<Rec> {
        if props::member(self.d, id, "fills").is_some() {
            return kalka_style::paint::fills(self.said, id).iter().filter_map(|f| self.fill(f, s.w, s.h)).collect();
        }
        let v = &s.css;
        let mut out = vec![];
        if let Some(c) = ground::color(v.get(GROUND)).filter(|c| c.a > 0.0) {
            let mut r = solid(c);
            let follows = ["background-color", "background"].iter().find_map(|n| self.said.follows(id, n));
            self.tie(&mut r, "colorVar", follows);
            out.push(r)
        }
        let at = |p: usize, i: usize, other: &'static str| {
            let all: Vec<&str> = list(v.get(p)).collect();
            all.get(i % all.len().max(1)).map_or(other.to_string(), |s| s.to_string())
        };
        let images: Vec<&str> = if matches!(v.get(IMAGE), "" | "none") { vec![] } else { list(v.get(IMAGE)).collect() };
        for (i, one) in images.iter().enumerate().rev() {
            if *one == "none" {
                continue;
            }
            let (size, place) = (at(IMAGE_SIZE, i, "auto"), at(IMAGE_PLACE, i, "0% 0%"));
            let made = match call(one) {
                Some(("url", inside)) => {
                    let p = self.picture(inside.trim_matches(['"', '\'']));
                    p.and_then(|p| self.placed(&p, s, &size, &place, &at(IMAGE_REPEAT, i, "repeat")))
                }
                // A pattern of small gradients has no words in Figma.
                Some(_) if matches!(size.as_str(), "auto" | "auto auto" | "cover" | "contain" | "100% 100%") => gradient(one, s.w, s.h),
                _ => None,
            };
            let Some(mut r) = made else { return self.painted(b, s, true).into_iter().collect() };
            if let Some(m) = Blend::of(&at(IMAGE_BLEND, i, "normal")) {
                r.put("blendMode", blend(m))
            }
            out.push(r)
        }
        out
    }
    /// A picture of a background, where CSS puts it.
    fn placed(&self, p: &Picture, s: &Seen, size: &str, place: &str, repeat: &str) -> Option<Rec> {
        let (w, h) = (s.w as f32, s.h as f32);
        let own = [p.w as f32, p.h as f32];
        let ([x, y, tw, th], again) = ground::tile([0.0, 0.0, w, h], Some(own), size, place, repeat)?;
        if tw <= 0.0 || th <= 0.0 {
            return None;
        }
        let holds = x <= 0.5 && y <= 0.5 && x + tw >= w - 0.5 && y + th >= h - 0.5;
        let middle = (x + tw / 2.0 - w / 2.0).abs() < 0.5 && (y + th / 2.0 - h / 2.0).abs() < 0.5;
        if holds && !(middle && size == "cover") {
            // The part of the picture that shows.
            let mut r = self.image_paint(p, "STRETCH");
            r.put("transform", matrix(Matrix { a: (w / tw).into(), b: 0.0, c: 0.0, d: (h / th).into(), e: (-x / tw).into(), f: (-y / th).into() }));
            return Some(r);
        }
        if holds {
            return Some(self.image_paint(p, "FILL"));
        }
        if middle && size == "contain" && again == [false, false] {
            return Some(self.image_paint(p, "FIT"));
        }
        let mut r = self.image_paint(p, "TILE");
        r.put("scale", tw / own[0]);
        (again == [true, true] && x.abs() < 0.5 && y.abs() < 0.5).then_some(r)
    }

    /// The picture of an `<img>`.
    pub fn shown_picture(&mut self, b: &Board, id: Id, s: &Seen) -> Vec<Rec> {
        if props::member(self.d, id, "fills").is_some() {
            return self.grounds(b, id, s);
        }
        let mut out = self.grounds(b, id, s);
        let src = self.d.attr(id, name::SRC).to_string();
        let mode = match s.css.get(FIT) {
            "cover" => "FILL",
            "contain" | "scale-down" => "FIT",
            _ => "STRETCH",
        };
        let own = if self.d.node(id).tag_name() == name::IMG { self.picture(&src).map(|p| self.image_paint(&p, mode)).or_else(|| self.drawn(&src, s)) } else { None };
        out.extend(own.or_else(|| self.painted(b, s, false)).map(|mut r| {
            if mode == "STRETCH" && r.text("imageScaleMode") == mode {
                r.put("transform", matrix(Matrix::SAME))
            }
            r
        }));
        out
    }

    /// The lines around a box.
    pub fn edges(&mut self, id: Id, s: &Seen, r: &mut Rec) {
        let widths = s.css.border();
        let widest = widths.iter().copied().fold(0.0, f64::max);
        let kept = kalka_style::stroke::strokes(self.said, id);
        let own = props::member(self.d, id, "strokes").is_some();
        let line = matches!(s.css.get(OUTLINE), "solid" | "dashed" | "dotted" | "double").then(|| s.css.px(OUTLINE_WIDTH)).filter(|w| *w > 0.0);
        if own {
            let paints: Vec<Rec> = kept.list.iter().filter_map(|k| self.fill(&k.paint, s.w, s.h)).collect();
            if let Some(k) = kept.list.last() {
                r.put("strokePaints", paints);
                r.put("strokeWeight", k.weight);
                r.put("strokeAlign", ["INSIDE", "CENTER", "OUTSIDE"][Align::ALL.iter().position(|a| *a == k.align).unwrap_or(0)]);
                r.put("strokeCap", ["NONE", "ROUND", "SQUARE", "ARROW_LINES", "ARROW_EQUILATERAL"][Cap::ALL.iter().position(|a| *a == k.cap).unwrap_or(0)]);
                r.put("strokeJoin", ["MITER", "BEVEL", "ROUND"][Join::ALL.iter().position(|a| *a == k.join).unwrap_or(0)]);
                if !k.dash.is_empty() {
                    r.put("dashPattern", k.dash.clone())
                }
            }
        } else {
            let (w, c, style) = if widest > 0.0 {
                let i = (0..4).find(|i| widths[*i] == widest).unwrap_or(0);
                (widest, s.css.get(EDGE + i), s.css.get(LINE + i))
            } else if let Some(w) = line {
                (w, s.css.get(OUTLINE_COLOR), s.css.get(OUTLINE))
            } else {
                return;
            };
            let Some(c) = ground::color(c).filter(|c| c.a > 0.0) else {
                // A clear border takes room all the same.
                if widest > 0.0 {
                    r.put("strokeWeight", w);
                    r.put("bordersTakeSpace", true)
                }
                return;
            };
            let mut p = solid(c);
            self.tie(&mut p, "colorVar", kept.list.first().and_then(|k| k.paint.follows.as_deref()));
            r.put("strokePaints", vec![p]);
            r.put("strokeWeight", w);
            let off = s.css.px(OUTLINE_OFFSET);
            r.put("strokeAlign", if widest > 0.0 || off <= 0.01 - w { "INSIDE" } else if off < 0.0 { "CENTER" } else { "OUTSIDE" });
            match style {
                "dashed" => r.put("dashPattern", vec![w * 3.0, w * 2.0]),
                "dotted" => r.put("dashPattern", vec![w, w]),
                _ => {}
            }
        }
        if widest > 0.0 {
            r.put("bordersTakeSpace", true);
            if widths.iter().any(|w| *w != widest) {
                r.put("borderStrokeWeightsIndependent", true);
                for (name, w) in ["borderTopWeight", "borderRightWeight", "borderBottomWeight", "borderLeftWeight"].into_iter().zip(widths) {
                    r.put(name, w)
                }
            }
        }
    }

    /// Shadows and blurs.
    pub fn lights(&mut self, id: Id, s: &Seen, text: bool, r: &mut Rec) {
        let said = kalka_style::effect::effects(self.said, id);
        let all = if props::member(self.d, id, "effects").is_some() || said.iter().any(|e| e.follows.iter().any(Option::is_some)) { said } else { computed(s, text) };
        let mut out: Vec<Rec> = vec![];
        for e in all {
            let kind = match e.kind {
                EffectKind::Drop => "DROP_SHADOW",
                EffectKind::Inner => "INNER_SHADOW",
                EffectKind::Blur | EffectKind::Front => "FOREGROUND_BLUR",
                EffectKind::Backdrop => "BACKGROUND_BLUR",
                // The app keeps them beside the layer.
                _ => continue,
            };
            let mut x = rec! { "type": kind, "visible": e.shown, "radius": e.radius };
            if e.kind.is_shadow() {
                for (name, v) in [("color", V::from(color(e.color))), ("offset", vector(e.x.into(), e.y.into()).into()), ("spread", e.spread.into()), ("blendMode", blend(e.blend).into())] {
                    x.put(name, v)
                }
                if e.kind == EffectKind::Drop {
                    x.put("showShadowBehindNode", false)
                }
                for (name, v) in ["xVar", "yVar", "radiusVar", "spreadVar", "colorVar"].into_iter().zip(&e.follows) {
                    self.tie(&mut x, name, v.as_deref())
                }
            }
            out.push(x)
        }
        if !out.is_empty() {
            r.put("effects", out)
        }
    }
}

/// The effects CSS comes to.
fn computed(s: &Seen, text: bool) -> Vec<Effect> {
    let mut out = vec![];
    let shadow = |v: &str| {
        let mut e = Effect { y: 0.0, radius: 0.0, ..Effect::default() };
        let mut n = 0;
        for w in words(v) {
            if w == "inset" {
                e.kind = EffectKind::Inner
            } else if let Some(p) = px(w) {
                *[&mut e.x, &mut e.y, &mut e.radius, &mut e.spread][n.min(3)] = p;
                n += 1
            } else if let Some(c) = ground::color(w) {
                e.color = c
            }
        }
        e
    };
    let v = s.css.get(if text { LETTER_SHADOW } else { SHADOW });
    if !matches!(v, "" | "none") {
        out.extend(list(v).map(shadow).filter(|e| e.color.a > 0.0))
    }
    for (f, v) in calls(s.css.get(FILTER)) {
        match f {
            "drop-shadow" => {
                let e = shadow(v);
                out.push(Effect { radius: e.radius * 2.0, ..e })
            }
            "blur" => out.push(Effect { kind: EffectKind::Blur, radius: px(v).unwrap_or(0.0) * 2.0, ..Effect::default() }),
            _ => {}
        }
    }
    out.extend(calls(s.css.get(BACKDROP)).filter(|c| c.0 == "blur").map(|c| Effect { kind: EffectKind::Backdrop, radius: px(c.1).unwrap_or(0.0) * 2.0, ..Effect::default() }));
    out
}
fn matrix_of(v: &Value) -> Matrix {
    let n = |k: &str, other: f32| f64::from(props::num_of(v.get(k), other));
    Matrix { a: n("m00", 1.0), b: n("m10", 0.0), c: n("m01", 0.0), d: n("m11", 1.0), e: n("m02", 0.0), f: n("m12", 0.0) }
}
