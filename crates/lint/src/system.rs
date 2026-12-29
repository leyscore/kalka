// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a document says for itself, which the rules hold it to in place of their own scales: its
//! variables, by what they are for, and its components, by what their copies look like.
use crate::read::{held, name_words, paints, what};
use kalka_doc::{Doc, Id, name};
use kalka_parts::variables::{VariableKind, Variables, number_of, resolve};
use kalka_style::flow::corners;
use kalka_style::{Kind, Rgba, Said};
use std::collections::HashMap;

/// A number variable and what it is worth in the modes on show, in pixels.
#[derive(Clone)]
pub(crate) struct Known {
    pub id: String,
    pub name: String,
    pub value: f32,
}

#[derive(Default)]
pub(crate) struct System {
    pub space: Vec<Known>,
    pub round: Vec<Known>,
    pub letters: Vec<Known>,
    /// The variable that has a colour, its id then its name.
    pub tints: HashMap<u32, (String, String)>,
    /// The colours of the variables, to find the nearest: how it is seen, its id and its name.
    pub shades: Vec<([f32; 3], String, String)>,
    /// What components to press or to write in are called, and their heights.
    pub heights: Vec<(Id, Vec<String>, f32)>,
    /// There are number or text variables a text could follow.
    pub types: bool,
    /// What a component looks like, and what it is called.
    models: HashMap<String, (Id, String)>,
    /// What costs little to read of each, so that few layers are looked at closely.
    outlines: std::collections::HashSet<(usize, i32, &'static str)>,
}

impl System {
    pub fn of(s: Said, copies: bool) -> System {
        let d = s.doc;
        let mut out = System::default();
        let vars = Variables::of(d);
        let worth = vars.shown();
        for (c, v) in vars.all() {
            let is = resolve(c.value(v, c.shown), &worth);
            match v.kind {
                VariableKind::Color => {
                    if let Some(k) = Rgba::parse(&is).filter(|k| k.a >= 1.0) {
                        out.shades.push((k.lab(), v.id.clone(), v.name.clone()));
                        out.tints.entry(k.bits()).or_insert_with(|| (v.id.clone(), v.name.clone()));
                    }
                }
                VariableKind::Number => {
                    out.types = true;
                    let Some(value) = number_of(&is).and_then(|(n, unit)| match unit {
                        "" | "px" => Some(n as f32),
                        "rem" => Some(n as f32 * 16.0),
                        _ => None,
                    }) else {
                        continue;
                    };
                    let known = Known { id: v.id.clone(), name: v.name.clone(), value };
                    let [space, round, letters] = is_for(&v.name, &v.scopes);
                    for (yes, list) in [(space, &mut out.space), (round, &mut out.round), (letters, &mut out.letters)] {
                        if yes {
                            list.push(known.clone())
                        }
                    }
                }
                VariableKind::Text => out.types = true,
                VariableKind::Flag => {}
            }
        }
        for c in kalka_parts::components(d) {
            if let Some(h) = kalka_style::value::px(&s.get(c, "height")).filter(|h| *h > 0.0) {
                // A variant is called after what sets it apart: its set says what it is.
                let named = kalka_parts::set_of(d, c).map_or_else(|| kalka_parts::component_name(d, c), |set| d.layer_name(set));
                out.heights.push((c, name_words(&named).iter().map(|w| w.to_string()).collect(), h))
            }
        }
        if copies {
            for c in kalka_parts::components(d).into_iter().filter(|c| !held(d, *c).is_empty()) {
                out.outlines.insert(outline(s, c));
                out.models.entry(marks(s, c)).or_insert_with(|| (c, kalka_parts::component_name(d, c)));
            }
        }
        out
    }
    /// The component a layer is a copy of, and its name.
    pub fn copied(&self, s: Said, id: Id) -> Option<&(Id, String)> {
        if self.models.is_empty() || !self.outlines.contains(&outline(s, id)) {
            return None;
        }
        self.models.get(&marks(s, id))
    }
}

/// Whether a number is for spaces, corners or sizes of text: by its scopes or, when it has none, by its
/// name.
fn is_for(name: &str, scopes: &[String]) -> [bool; 3] {
    if !scopes.is_empty() && scopes.iter().all(|s| s != "ALL_SCOPES") {
        return ["GAP", "CORNER_RADIUS", "FONT_SIZE"].map(|n| scopes.iter().any(|s| s == n));
    }
    let words = name_words(name);
    let any = |all: &[&str]| words.iter().any(|w| all.contains(&&**w));
    let pair = |a: &[&str], b: &str| words.windows(2).any(|w| a.contains(&&*w[0]) && w[1] == b);
    [any(&["gap", "gutter", "padding", "space", "spacing"]), any(&["corner", "corners", "radii", "radius", "rounded"]), any(&["fontsize", "textsize", "typescale"]) || pair(&["font", "text"], "size") || pair(&["type"], "scale")]
}

fn outline(s: Said, id: Id) -> (usize, i32, &'static str) {
    (held(s.doc, id).len(), corners(s, id)[0].round() as i32, s.doc.node(id).tag())
}
/// What makes two layers copies of one element: the same tag and classes, the same tree of layers four
/// levels deep, the same fill and corners.
pub(crate) fn marks(s: Said, id: Id) -> String {
    let d = s.doc;
    let mut classes: Vec<&str> = d.attr(id, name::CLASS).split_whitespace().collect();
    classes.sort_unstable();
    let fill = paints(s, id, what(d, id)).into_iter().rev().find(|f| f.shown && f.kind == Kind::Solid).map(|f| f.color.bits());
    let mut out = format!("{:?} {classes:?} {fill:?}", outline(s, id));
    fn go(d: &Doc, id: Id, deep: u8, out: &mut String) {
        for k in held(d, id) {
            out.push_str(&format!(",{:?}", what(d, k)));
            if deep > 0 {
                out.push('(');
                go(d, k, deep - 1, out);
                out.push(')')
            }
        }
    }
    go(d, id, 3, &mut out);
    out
}
