// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Lottie files, as After Effects and the like export them. <https://lottie.github.io/lottie-spec/>
//!
//! A file is read once; any of its moments is then written as an SVG, which whoever asked draws. Nothing is opened
//! beside the file: a picture shows when it is in it. Expressions are programs, and are not run: the value they
//! were saved with stays.
mod shapes;
mod words;
mod value;

use kalka_vector::Matrix;
use serde_json::Value as Json;
use shapes::Item;
use std::collections::HashMap;
use std::fmt::Write;
use std::time::Duration;
use value::{Anim, num};

/// How deep one animation goes in another at most.
const DEEP: usize = 16;
/// The most a moment is written in: a small file can name itself in itself many times.
const LONGEST: usize = 8 << 20;

pub struct Lottie {
    /// Its size, in the units of its drawing.
    pub w: f64,
    pub h: f64,
    /// Pictures a second.
    pub rate: f64,
    from: f64,
    to: f64,
    layers: Vec<Layer>,
    assets: HashMap<String, Asset>,
    fonts: HashMap<String, (String, u32, bool)>,
    /// How each font names its weight, as its letters do.
    styles: HashMap<String, String>,
    /// The letters the file brings with it, by family, then by what they are.
    letters: HashMap<(String, String), words::Letter>,
}
enum Asset {
    Layers(Vec<Layer>),
    /// What is in the file, as an address of itself, and its size.
    Picture(String, f64, f64),
}
struct Layer {
    id: Option<i64>,
    parent: Option<i64>,
    from: f64,
    to: f64,
    /// When what is in it begins, and how much slower it goes.
    start: f64,
    slow: f64,
    by: Move,
    /// Turned the way it goes.
    turns: bool,
    kind: Kind,
    masks: Vec<Mask>,
    /// How another layer cuts this one, and which: the one before when it does not say.
    matte: Option<(u8, Option<i64>)>,
    is_matte: bool,
    blend: &'static str,
    blur: Option<Anim>,
}
enum Kind {
    Inner { of: String, w: f64, h: f64, time: Option<Anim> },
    Solid { w: f64, h: f64, color: String },
    Picture(String),
    Shapes(Vec<Item>),
    Text(Box<words::Text>),
    Nothing,
}
struct Mask {
    /// `a`dds, `s`ubtracts or `i`ntersects.
    how: u8,
    path: Anim,
    closed: Option<bool>,
    opacity: Anim,
    other_way: bool,
}

/// Where a layer or a group is.
#[derive(Clone, Debug, Default)]
pub(crate) struct Move {
    anchor: Anim,
    at: Anim,
    /// Its place told one number at a time.
    apart: Option<[Anim; 2]>,
    scale: Anim,
    turn: Anim,
    skew: Anim,
    axis: Anim,
    opacity: Anim,
}
impl Move {
    fn read(j: &Json) -> Move {
        let a = |n: &str| Anim::read(&j[n]);
        let p = &j["p"];
        let apart = (p["s"] == true || p["s"] == 1).then(|| [Anim::read(&p["x"]), Anim::read(&p["y"])]);
        let turn = if j.get("r").is_some() { a("r") } else { a("rz") };
        Move { anchor: a("a"), at: if apart.is_some() { Anim::default() } else { a("p") }, apart, scale: a("s"), turn, skew: a("sk"), axis: a("sa"), opacity: a("o") }
    }
    fn place(&self, t: f64) -> (f64, f64) {
        match &self.apart {
            Some([x, y]) => (x.one(t, 0.0), y.one(t, 0.0)),
            None => self.at.two(t, 0.0),
        }
    }
    fn at(&self, t: f64) -> Matrix {
        self.whole(t, 0.0)
    }
    /// The same, turned a little more.
    fn whole(&self, t: f64, more: f64) -> Matrix {
        let ((x, y), (sx, sy)) = (self.place(t), self.scale.two(t, 100.0));
        self.made((x, y), (sx / 100.0, sy / 100.0), self.turn.one(t, 0.0) + more, t)
    }
    /// Done so many times, as a repeater does.
    fn times(&self, t: f64, n: f64) -> Matrix {
        let ((x, y), (sx, sy)) = (self.place(t), self.scale.two(t, 100.0));
        let k = |s: f64| (s / 100.0).abs().powf(n);
        let (ax, ay) = self.anchor.two(t, 0.0);
        // It turns around its anchor, and goes on from where it is.
        Matrix::moved(x * n, y * n) * Matrix::moved(ax, ay) * self.made((0.0, 0.0), (k(sx), k(sy)), self.turn.one(t, 0.0) * n, t)
    }
    fn made(&self, (x, y): (f64, f64), (sx, sy): (f64, f64), turn: f64, t: f64) -> Matrix {
        let (ax, ay) = self.anchor.two(t, 0.0);
        let (skew, axis) = (self.skew.one(t, 0.0), self.axis.one(t, 0.0));
        let leans = if skew == 0.0 {
            Matrix::SAME
        } else {
            Matrix::turn(-axis) * Matrix { c: (-skew.clamp(-89.0, 89.0)).to_radians().tan(), ..Matrix::SAME } * Matrix::turn(axis)
        };
        Matrix::moved(x, y) * Matrix::turn(turn) * leans * Matrix::scale(sx, sy) * Matrix::moved(-ax, -ay)
    }
    fn opacity(&self, t: f64) -> f64 {
        (self.opacity.one(t, 100.0) / 100.0).clamp(0.0, 1.0)
    }
    /// The way it goes, in degrees.
    fn way(&self, t: f64) -> f64 {
        let (a, b) = (self.place(t - 0.05), self.place(t + 0.05));
        if a == b { 0.0 } else { (b.1 - a.1).atan2(b.0 - a.0).to_degrees() }
    }
}

/// What is being written: gradients and masks, then what is seen.
#[derive(Default)]
pub(crate) struct Out {
    defs: String,
    body: String,
    made: usize,
    /// Layers looked at so far.
    looked: usize,
}
impl Out {
    fn id(&mut self) -> String {
        self.made += 1;
        format!("k{}", self.made)
    }
    fn is_full(&self) -> bool {
        self.defs.len() + self.body.len() > LONGEST || self.looked > 200_000
    }
}
/// The same file with its pictures in it: `beside` finds one by the name the file gives it. `None` for what is not
/// JSON.
pub fn whole(bytes: &[u8], beside: &dyn Fn(&str) -> Option<Vec<u8>>) -> Option<Vec<u8>> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let mut j: Json = serde_json::from_slice(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes)).ok()?;
    let mut changed = false;
    for a in j["assets"].as_array_mut().into_iter().flatten() {
        let Some(p) = a["p"].as_str().filter(|p| !p.starts_with("data:")) else { continue };
        let Some(b) = beside(&format!("{}{p}", a["u"].as_str().unwrap_or(""))) else { continue };
        let kind = match &b[..] {
            [0x89, b'P', ..] => "png",
            [0xff, 0xd8, ..] => "jpeg",
            [b'G', b'I', b'F', ..] => "gif",
            [b'R', b'I', b'F', b'F', ..] => "webp",
            [b'<', ..] => "svg+xml",
            _ => continue,
        };
        a["p"] = format!("data:image/{kind};base64,{}", STANDARD.encode(&b)).into();
        a["u"] = "".into();
        a["e"] = 1.into();
        changed = true
    }
    if changed { serde_json::to_vec(&j).ok() } else { Some(bytes.to_vec()) }
}
pub(crate) fn css_color(v: &[f64]) -> String {
    // Old files count to 255.
    let k = if v.iter().take(3).any(|c| *c > 1.0) { 1.0 } else { 255.0 };
    let c = |i: usize| (v.get(i).copied().unwrap_or(0.0) * k).round().clamp(0.0, 255.0) as u8;
    format!("#{:02x}{:02x}{:02x}", c(0), c(1), c(2))
}
fn safe(s: &str) -> String {
    s.chars().filter(|c| !c.is_control()).map(|c| match c { '&' => "&amp;".into(), '<' => "&lt;".into(), '>' => "&gt;".into(), '"' => "&quot;".into(), '\'' => "&#39;".into(), c => c.to_string() }).collect()
}

impl Lottie {
    /// `None` for what is not a Lottie file, or has nothing that lasts.
    pub fn read(bytes: &[u8]) -> Option<Lottie> {
        let j: Json = serde_json::from_slice(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes)).ok()?;
        let n = |k: &str| num(&j[k]);
        let (w, h, rate, from, to) = (n("w")?, n("h")?, n("fr")?, n("ip").unwrap_or(0.0), n("op")?);
        if !(w >= 1.0 && h >= 1.0 && w <= 1e5 && h <= 1e5 && (0.01..=1000.0).contains(&rate) && to > from && to - from < 1e7) {
            return None;
        }
        let assets = j["assets"].as_array().into_iter().flatten().filter_map(|a| {
            let id = a["id"].as_str().map(String::from).or_else(|| Some(a["id"].as_i64()?.to_string()))?;
            let asset = match a["p"].as_str() {
                _ if a["layers"].is_array() => Asset::Layers(layers_of(&a["layers"])),
                Some(p) if p.starts_with("data:image/") => Asset::Picture(p.into(), num(&a["w"])?, num(&a["h"])?),
                _ => return None,
            };
            Some((id, asset))
        });
        let fonts = j["fonts"]["list"].as_array().into_iter().flatten().filter_map(|f| {
            let style = f["fStyle"].as_str().unwrap_or("").to_lowercase();
            let weights = [("thin", 100), ("extralight", 200), ("semibold", 600), ("demi", 600), ("extrabold", 800), ("black", 900), ("heavy", 900), ("bold", 700), ("light", 300), ("medium", 500)];
            let bare: String = style.chars().filter(|c| c.is_alphanumeric()).collect();
            let weight = weights.iter().find(|w| bare.contains(w.0)).map_or(400, |w| w.1);
            Some((f["fName"].as_str()?.into(), (f["fFamily"].as_str()?.into(), weight, bare.contains("italic") || bare.contains("oblique"))))
        });
        let styles = j["fonts"]["list"].as_array().into_iter().flatten().filter_map(|f| Some((f["fName"].as_str()?.into(), f["fStyle"].as_str()?.to_lowercase()))).collect();
        Some(Lottie { w, h, rate, from, to, assets: assets.collect(), fonts: fonts.collect(), styles, letters: words::letters(&j["chars"]), layers: layers_of(&j["layers"]) }).filter(|l| !l.layers.is_empty())
    }
    /// How long it is, once through.
    pub fn long(&self) -> Duration {
        Duration::from_secs_f64((self.to - self.from) / self.rate)
    }
    /// How it looks at a moment, as one SVG `wide` pixels wide.
    pub fn svg(&self, at: Duration, wide: f64) -> String {
        let t = (self.from + at.as_secs_f64() * self.rate).min(self.to - 1e-3);
        let mut out = Out::default();
        self.draw(&self.layers, t, (self.w, self.h), 0, &mut out);
        format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{wide}\" height=\"{}\" viewBox=\"0 0 {} {}\"><defs>{}</defs>{}</svg>",
            wide * self.h / self.w,
            self.w,
            self.h,
            out.defs,
            out.body
        )
    }

    fn draw(&self, all: &[Layer], t: f64, size: (f64, f64), deep: usize, out: &mut Out) {
        for (i, l) in all.iter().enumerate().rev() {
            out.looked += 1;
            if l.is_matte || !l.shows(t) || out.is_full() {
                continue;
            }
            let was = std::mem::take(&mut out.body);
            self.one(all, l, t, size, deep, out);
            let mut own = std::mem::replace(&mut out.body, was);
            if own.is_empty() {
                continue;
            }
            if let Some((how, of)) = l.matte {
                let matte = match of {
                    Some(id) => all.iter().find(|m| m.id == Some(id)),
                    None => i.checked_sub(1).map(|n| &all[n]),
                };
                let was = std::mem::take(&mut out.body);
                if let Some(m) = matte.filter(|m| m.shows(t)) {
                    self.one(all, m, t, size, deep, out)
                }
                let cut = std::mem::replace(&mut out.body, was);
                let id = out.id();
                own = through(out, &id, how, &cut, &own, size)
            }
            out.body.push_str(&own)
        }
    }
    /// One layer where it is, with its own masks.
    fn one(&self, all: &[Layer], l: &Layer, t: f64, size: (f64, f64), deep: usize, out: &mut Out) {
        let by = placed(all, l, t);
        let seen = l.by.opacity(t);
        if seen <= 0.0 {
            return;
        }
        let was = std::mem::take(&mut out.body);
        match &l.kind {
            // What is painted once needs no group around it to be half there.
            Kind::Shapes(items) => shapes::write(items, t, by, 1.0, out),
            kind => {
                let Matrix { a, b, c, d, e, f } = by;
                let _ = write!(out.body, "<g transform=\"matrix({a:.5} {b:.5} {c:.5} {d:.5} {e:.3} {f:.3})\">");
                let head = out.body.len();
                self.inside(kind, l, t, deep, out);
                if out.body.len() == head { out.body.clear() } else { out.body.push_str("</g>") }
            }
        }
        let mut own = std::mem::replace(&mut out.body, was);
        if own.is_empty() {
            return;
        }
        for m in l.masks.chunk_by(|_, b| b.how != b'i') {
            own = cut_by(m, t, by, &own, size, out)
        }
        let mut look = String::new();
        if seen < 1.0 {
            let _ = write!(look, "opacity:{seen:.4};");
        }
        if !l.blend.is_empty() {
            let _ = write!(look, "mix-blend-mode:{};", l.blend);
        }
        if let Some(b) = l.blur.as_ref().map(|b| b.one(t, 0.0) * 0.3).filter(|b| *b > 0.01) {
            let _ = write!(look, "filter:blur({:.2}px);", b.min(500.0));
        }
        if look.is_empty() { out.body.push_str(&own) } else { let _ = write!(out.body, "<g style=\"{look}\">{own}</g>"); }
    }
    fn inside(&self, kind: &Kind, l: &Layer, t: f64, deep: usize, out: &mut Out) {
        match kind {
            Kind::Inner { of, w, h, time } => {
                let Some(Asset::Layers(all)) = self.assets.get(of).filter(|_| deep < DEEP) else { return };
                let t = time.as_ref().map_or((t - l.start) / l.slow, |a| a.one(t, 0.0) * self.rate);
                let was = std::mem::take(&mut out.body);
                self.draw(all, t, (*w, *h), deep + 1, out);
                let own = std::mem::replace(&mut out.body, was);
                if own.is_empty() {
                    return;
                }
                let id = out.id();
                let _ = write!(out.defs, "<clipPath id=\"{id}\"><path d=\"M0 0H{w}V{h}H0Z\"/></clipPath>");
                let _ = write!(out.body, "<g clip-path=\"url(#{id})\">{own}</g>");
            }
            Kind::Solid { w, h, color } => {
                let _ = write!(out.body, "<path d=\"M0 0H{w}V{h}H0Z\" fill=\"{color}\"/>");
            }
            Kind::Picture(id) => {
                if let Some(Asset::Picture(of, w, h)) = self.assets.get(id) {
                    let _ = write!(out.body, "<image href=\"{}\" width=\"{w}\" height=\"{h}\" preserveAspectRatio=\"none\"/>", safe(of));
                }
            }
            Kind::Text(text) => text.write(self, t, out),
            Kind::Shapes(_) | Kind::Nothing => {}
        }
    }
}

/// Where a layer is, with all those it goes with.
fn placed(all: &[Layer], l: &Layer, t: f64) -> Matrix {
    let mut m = l.by.whole(t, if l.turns { l.by.way(t) } else { 0.0 });
    let mut up = l.parent;
    // One could go with itself.
    for _ in 0..all.len() {
        let Some(p) = up.and_then(|id| all.iter().find(|o| o.id == Some(id))) else { break };
        m = p.by.at(t) * m;
        up = p.parent
    }
    m
}
/// A picture seen through another one: where that is, or where it is light, or the other way around.
fn through(out: &mut Out, id: &str, how: u8, cut: &str, own: &str, (w, h): (f64, f64)) -> String {
    let head = format!("maskUnits=\"userSpaceOnUse\" x=\"0\" y=\"0\" width=\"{w}\" height=\"{h}\"");
    let _ = match how {
        1 => write!(out.defs, "<mask id=\"{id}\" {head} style=\"mask-type:alpha\">{cut}</mask>"),
        3 => write!(out.defs, "<mask id=\"{id}\" {head}>{cut}</mask>"),
        // Black where it was, over white; or as dark as it was light.
        _ => {
            let to = if how == 2 { "0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" } else { "0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .2126 .7152 .0722 0 0" };
            let filter = format!("filterUnits=\"userSpaceOnUse\" x=\"0\" y=\"0\" width=\"{w}\" height=\"{h}\" color-interpolation-filters=\"sRGB\"");
            write!(out.defs, "<filter id=\"{id}f\" {filter}><feColorMatrix type=\"matrix\" values=\"{to}\"/></filter><mask id=\"{id}\" {head}><path d=\"M0 0H{w}V{h}H0Z\" fill=\"#fff\"/><g filter=\"url(#{id}f)\">{cut}</g></mask>")
        }
    };
    format!("<g mask=\"url(#{id})\">{own}</g>")
}
/// Masks that add to each other or take away, as one.
fn cut_by(all: &[Mask], t: f64, by: Matrix, own: &str, (w, h): (f64, f64), out: &mut Out) -> String {
    let Some(first) = all.first() else { return own.into() };
    let all_of_it = format!("M0 0H{w}V{h}H0Z");
    let mut inside = if first.how == b's' { format!("<path d=\"{all_of_it}\" fill=\"#fff\"/>") } else { String::new() };
    for m in all {
        let d = kalka_vector::Path::one(shapes::closed_as(&m.path.at(t), m.closed)).through(&by).write();
        let d = if m.other_way { format!("{all_of_it}{d}") } else { d };
        let seen = (m.opacity.one(t, 100.0) / 100.0).clamp(0.0, 1.0);
        let _ = write!(inside, "<path d=\"{d}\" fill=\"{}\" fill-opacity=\"{seen:.3}\"{}/>", if m.how == b's' { "#000" } else { "#fff" }, if m.other_way { " fill-rule=\"evenodd\"" } else { "" });
    }
    let id = out.id();
    through(out, &id, 3, &inside, own, (w, h))
}

impl Layer {
    fn shows(&self, t: f64) -> bool {
        self.from <= t && t < self.to
    }
}
fn layers_of(j: &Json) -> Vec<Layer> {
    j.as_array().into_iter().flatten().filter_map(layer).collect()
}
fn layer(j: &Json) -> Option<Layer> {
    let n = |k: &str| num(&j[k]);
    let id = |k: &str| j[k].as_i64();
    let kind = match j["ty"].as_i64()? {
        _ if j["hd"] == true => Kind::Nothing,
        0 => Kind::Inner { of: j["refId"].as_str()?.into(), w: n("w").unwrap_or(0.0), h: n("h").unwrap_or(0.0), time: j.get("tm").map(Anim::read).filter(|a| !a.is_empty()) },
        1 => Kind::Solid { w: n("sw").unwrap_or(0.0), h: n("sh").unwrap_or(0.0), color: j["sc"].as_str().filter(|c| c.len() == 7 && c.starts_with('#') && c[1..].bytes().all(|b| b.is_ascii_hexdigit())).unwrap_or("#000000").into() },
        2 => Kind::Picture(j["refId"].as_str()?.into()),
        4 => Kind::Shapes(shapes::read(&j["shapes"], 0)),
        5 => Kind::Text(Box::new(words::Text::read(&j["t"]))),
        _ => Kind::Nothing,
    };
    let masks = j["masksProperties"].as_array().into_iter().flatten().filter_map(|m| {
        let how = *m["mode"].as_str()?.as_bytes().first()?;
        // The others light and darken: rare, and close to adding.
        let how = match how {
            b'n' => return None,
            b's' | b'i' => how,
            _ => b'a',
        };
        Some(Mask { how, path: Anim::read(&m["pt"]), closed: m["cl"].as_bool(), opacity: Anim::read(&m["o"]), other_way: m["inv"] == true })
    });
    let blur = j["ef"].as_array().into_iter().flatten().find(|e| e["ty"] == 29 && e["en"] != 0).map(|e| Anim::read(&e["ef"][0]["v"]));
    const BLENDS: [&str; 16] = ["", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity"];
    Some(Layer {
        id: id("ind"),
        parent: id("parent"),
        from: n("ip").unwrap_or(0.0),
        to: n("op").unwrap_or(f64::MAX),
        start: n("st").unwrap_or(0.0),
        slow: n("sr").filter(|v| v.abs() > 1e-6).unwrap_or(1.0),
        by: Move::read(&j["ks"]),
        turns: n("ao") == Some(1.0),
        kind,
        masks: masks.collect(),
        matte: n("tt").filter(|t| (1.0..=4.0).contains(t)).map(|t| (t as u8, id("tp"))),
        is_matte: n("td") == Some(1.0),
        blend: n("bm").and_then(|b| BLENDS.get(b.max(0.0) as usize)).copied().unwrap_or(""),
        blur,
    })
}
#[cfg(test)]
mod tests;
