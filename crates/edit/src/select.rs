// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Selecting from what is selected: what is around it, in it, or like it.
use crate::Editor;
use kalka_doc::{Id, name};
use std::collections::HashSet;

/// What layers have to share.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Same {
    Fill,
    Stroke,
    Effect,
    /// How words are set.
    Words,
    Font,
    Instance,
    Everything,
}

const FILL: &[&str] = &["background-color", "background-image", "background", "fill"];
const STROKE: &[&str] = &["border", "border-width", "border-style", "border-color", "border-top", "border-right", "border-bottom", "border-left", "outline", "stroke", "stroke-width"];
const EFFECT: &[&str] = &["box-shadow", "text-shadow", "filter", "backdrop-filter"];
const FONT: &[&str] = &["font", "font-family", "font-weight", "font-style"];
const WORDS: &[&str] = &["font", "font-family", "font-weight", "font-style", "font-size", "line-height", "letter-spacing", "text-align", "text-transform", "text-decoration"];
const OTHERS: &[&str] = &["opacity", "border-radius", "mix-blend-mode"];

impl Editor {
    pub fn pick_parent(&mut self) {
        let up: Vec<Id> = self.in_order().into_iter().filter_map(|i| self.doc.parent(i)).filter(|p| self.doc.is_layer(*p)).collect();
        if !up.is_empty() {
            self.pick(up)
        }
    }
    pub fn pick_children(&mut self) {
        let down: Vec<Id> = self.in_order().into_iter().flat_map(|i| self.doc.layers(i).collect::<Vec<_>>()).filter(|c| self.is_free(*c)).collect();
        if !down.is_empty() {
            self.pick(down)
        }
    }
    /// What is beside the selection and is not in it.
    pub fn pick_inverse(&mut self) {
        let set: HashSet<Id> = self.picked.iter().copied().collect();
        let mut parents: Vec<Id> = vec![];
        for p in self.picked.iter().filter_map(|i| self.doc.parent(*i)) {
            if !parents.contains(&p) {
                parents.push(p)
            }
        }
        if parents.is_empty() {
            parents.push(self.body())
        }
        let v: Vec<Id> = parents.into_iter().flat_map(|p| self.doc.layers(p).collect::<Vec<_>>()).filter(|l| !set.contains(l) && self.is_free(*l)).collect();
        self.pick(v)
    }

    /// The layers of the page that stand where the one selected does in frames made the same way: the
    /// same names on the way from the artboard.
    pub fn pick_matching(&mut self) {
        let Some(first) = self.picked.first().copied() else { return };
        let way = |id: Id| -> Vec<(String, &str)> {
            let up: Vec<Id> = self.doc.up(id).filter(|u| self.doc.is_layer(*u)).collect();
            // The artboards have names of their own.
            up[..up.len().max(2) - 1].iter().map(|u| (self.named(*u), self.doc.attr(*u, name::KALKA_TYPE))).collect()
        };
        let (deep, wanted, called) = (self.doc.up(first).count(), way(first), self.named(first));
        let v: Vec<Id> = self.doc.walk(self.body()).filter(|i| self.doc.is_layer(*i) && self.named(*i) == called && self.doc.up(*i).count() == deep && way(*i) == wanted && self.is_free(*i)).collect();
        self.pick(v)
    }
    /// Its own name; what words say is not one.
    fn named(&self, id: Id) -> String {
        let own = self.doc.attr(id, name::KALKA_NAME);
        if own.is_empty() && self.doc.is_text_layer(id) { String::new() } else { self.doc.layer_name(id) }
    }

    /// The layers of the page that have something the same as one of those selected.
    pub fn pick_same(&mut self, what: Same) {
        let wanted: HashSet<String> = self.picked.iter().filter_map(|i| self.said(*i, what)).collect();
        if wanted.is_empty() {
            return;
        }
        let v: Vec<Id> = self.doc.walk(self.body()).filter(|i| self.doc.is_layer(*i) && self.said(*i, what).is_some_and(|s| wanted.contains(&s)) && self.is_free(*i)).collect();
        // One can be in another: both were asked for, but moving both would move the inner one twice.
        self.pick(v)
    }
    /// What a layer says of it, in one text; nothing when it has none.
    fn said(&self, id: Id, what: Same) -> Option<String> {
        let d = &self.doc;
        let words = d.is_text_layer(id);
        let all = |names: &[&str]| -> Option<String> {
            let v: Vec<_> = names.iter().map(|n| d.look(id, n)).collect();
            v.iter().any(|v| !v.is_empty() && v != "none").then(|| v.join("|"))
        };
        match what {
            // The fill of words is their colour.
            Same::Fill if words => all(&["color"]),
            Same::Fill => all(FILL),
            Same::Stroke => all(STROKE),
            Same::Effect => all(EFFECT),
            Same::Font => words.then(|| all(FONT)).flatten(),
            Same::Words => words.then(|| all(WORDS)).flatten(),
            Same::Instance => (d.attr(id, name::KALKA_TYPE) == "instance").then(|| component_of(d.attr(id, name::KALKA_PROPS))).flatten(),
            Same::Everything => {
                let v: Vec<String> = [&["color"][..], FILL, STROKE, EFFECT, WORDS, OTHERS].iter().map(|n| all(n).unwrap_or_default()).collect();
                Some(format!("{}|{}", d.attr(id, name::KALKA_TYPE), v.join("|")))
            }
        }
    }
}

/// `"componentId":"k:12"` in what the app keeps about a layer.
fn component_of(props: &str) -> Option<String> {
    let v = props.split_once("\"componentId\"")?.1.trim_start().strip_prefix(':')?.trim_start().strip_prefix('"')?;
    Some(v.split_once('"')?.0.into())
}
