// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What Figma puts in the clipboard: a page whose comments hold, between marks, the same records as a file.
use crate::css::Mat;
use crate::kiwi::key;
use crate::record::Fig;
use base64::Engine;
use kalka_doc::Doc;
use kalka_files::{Added, Bad};
use kalka_gfx::Rect;
use std::collections::HashMap;

/// A layer copied in Figma, as HTML that stands alone.
pub struct Copied {
    pub html: String,
    /// On Figma's canvas, before it is turned.
    pub rect: Rect,
    /// A frame or a component: it can be an artboard.
    pub frame: bool,
}
pub struct Clip {
    pub layers: Vec<Copied>,
    /// Some fills show a picture: Figma copies its name, not the picture.
    pub lacks_pictures: bool,
}

fn between<'a>(html: &'a str, mark: &str) -> Option<&'a str> {
    let (_, rest) = html.split_once(&format!("({mark})"))?;
    Some(rest.split_once(&format!("(/{mark})"))?.0)
}
/// Whether this page was copied in Figma.
pub fn is_copied(html: &str) -> bool {
    between(html, "figmeta").is_some() && between(html, "figma").is_some()
}

/// The layers of a page copied in Figma, the lowest first.
pub fn copied(html: &str) -> Result<Clip, Bad> {
    let not = || Bad("What was copied in Figma could not be read.".into());
    let packed: String = between(html, "figma").ok_or_else(not)?.split_whitespace().collect();
    let records = base64::engine::general_purpose::STANDARD.decode(packed).map_err(|_| not())?;
    let f = Fig::read(&records)?;
    // Where each record stands, and how large Figma made it: a text may only say that it fits its words.
    let places: HashMap<String, (Rect, bool)> = f
        .all()
        .map(|(r, s)| {
            let (size, m) = (s.get(key::size), Mat::of(s.get(key::transform)));
            let (w, h) = (size.get(key::x).num(100.0), size.get(key::y).num(40.0));
            let mid = (m.a * w / 2.0 + m.c * h / 2.0 + m.e, m.b * w / 2.0 + m.d * h / 2.0 + m.f);
            let frame = matches!(s.word(key::r#type), "FRAME" | "SYMBOL") && !s.yes(key::resizeToFit, false);
            (f.id_of(r).to_string(), (Rect::new((mid.0 - w / 2.0) as f32, (mid.1 - h / 2.0) as f32, w as f32, h as f32), frame))
        })
        .collect();
    let mut lacks = false;
    let (d, ..) = kalka_files::from_files("Figma", crate::read_records(&records, Added::new(), HashMap::new(), &mut lacks)?)?;
    let worth = variables(&d);
    let mut layers = vec![];
    for p in d.pages().iter().filter(|p| !p.internal) {
        for id in d.layers(p.body) {
            let Some((rect, frame)) = places.get(d.attr(id, kalka_doc::name::KALKA_ID)) else { continue };
            layers.push(Copied { html: alone(&d.outer_html(id), &worth), rect: *rect, frame: *frame })
        }
    }
    if layers.is_empty() { Err(not()) } else { Ok(Clip { layers, lacks_pictures: lacks }) }
}

/// What the custom properties are worth in the first mode.
fn variables(d: &Doc) -> HashMap<String, String> {
    let mut all = HashMap::new();
    for s in d.sheets() {
        for line in s.css.lines().map(str::trim).filter(|l| l.starts_with("--")) {
            if let Some((name, v)) = line.trim_end_matches(';').split_once(':') {
                all.entry(name.trim().to_string()).or_insert_with(|| v.trim().to_string());
            }
        }
    }
    all
}
/// The document it goes to has not these variables: each is written as what it is worth.
fn alone(html: &str, worth: &HashMap<String, String>) -> String {
    let mut out = html.to_string();
    // One may follow another.
    for _ in 0..8 {
        let (mut next, mut rest, mut changed) = (String::with_capacity(out.len()), &*out, false);
        while let Some(i) = rest.find("var(--") {
            let name = &rest[i + 4..];
            let name = &name[..name.find(|c: char| c == ')' || c == ',').unwrap_or(name.len())];
            let after = i + 4 + name.len();
            next.push_str(&rest[..i]);
            match worth.get(name.trim()).filter(|_| rest[after..].starts_with(')')) {
                Some(v) => {
                    kalka_doc::escape_attr(&mut next, v);
                    rest = &rest[after + 1..];
                    changed = true
                }
                None => {
                    next.push_str(&rest[i..after]);
                    rest = &rest[after..]
                }
            }
        }
        next.push_str(rest);
        out = next;
        if !changed {
            break;
        }
    }
    out
}
