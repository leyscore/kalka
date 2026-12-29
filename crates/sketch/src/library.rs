// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a file shares between its layers: its swatches, as variables, and its styles.
use crate::css::{Body, borders, rgba};
use crate::text::{main, runs};
use crate::Sketch;
use kalka_doc::Id;
use kalka_foreign::{Css, color_css, is_of_letters, items, make_style, only, word};
use kalka_parts::variables::{VariableKind, Variables};
use kalka_parts::styles::{StyleUse, use_style};
use serde_json::Value;

/// A shared style, as the styles of Kalka made of it, each with what it says.
#[derive(Default)]
pub struct Shared {
    made: Vec<(StyleUse, Id, String)>,
}

/// The properties a style of this use is about.
fn is_of(u: StyleUse, name: &str) -> bool {
    match u {
        StyleUse::Text => is_of_letters(name),
        StyleUse::Effect => matches!(name, "box-shadow" | "filter" | "backdrop-filter"),
        _ => name.starts_with("background-"),
    }
}
fn part(u: StyleUse, css: &str) -> String {
    only(css, |k| is_of(u, k))
}

/// A style by its id in the file, with its name.
pub fn styles(document: &Value) -> impl Iterator<Item = (&str, &str, &Value)> {
    let own = ["layerStyles", "layerTextStyles"].into_iter().flat_map(|k| items(&document[k]["objects"])).map(|s| (s, word(s, "do_objectID")));
    // Those of libraries: layers name them by the id they have here.
    let from = ["foreignLayerStyles", "foreignTextStyles"].into_iter().flat_map(|k| items(&document[k])).map(|s| (&s["localSharedStyle"], word(&s["localSharedStyle"], "do_objectID")));
    own.chain(from).map(|(s, id)| (id, word(s, "name"), &s["value"]))
}

impl<'f> Sketch<'f> {
    pub fn read_swatches(&mut self, document: &'f Value) {
        let own = items(&document["sharedSwatches"]["objects"]).iter();
        let from = items(&document["foreignSwatches"]).iter().map(|s| &s["localSwatch"]);
        // Before swatches a document had colours with a name, which layers do not know of.
        let old = items(&document["assets"]["colorAssets"]).iter();
        let all: Vec<(&str, &str, [f64; 4])> = own
            .chain(from)
            .map(|s| (word(s, "do_objectID"), word(s, "name"), rgba(&s["value"])))
            .chain(old.map(|s| ("", word(s, "name"), rgba(&s["color"]))))
            .filter(|s| !s.1.trim().is_empty())
            .collect();
        if all.is_empty() {
            return;
        }
        let mut v = Variables::of(&self.d);
        v.add_collection(&mut self.d, "Colors");
        let ids: Vec<String> = all.iter().map(|s| v.add(&mut self.d, 0, s.1, VariableKind::Color, &color_css(s.2))).collect();
        v.save(&mut self.d, "Open");
        for ((swatch, _, color), id) in all.into_iter().zip(ids) {
            if let Some(x) = v.get(&id).filter(|_| !swatch.is_empty()) {
                self.swatches.insert(swatch, (format!("var({})", x.prop), color));
            }
        }
    }

    pub fn read_styles(&mut self, document: &'f Value) {
        for (id, name, value) in styles(document) {
            if self.styles.insert(id, value).is_some() {
                continue;
            }
            let mut made = Shared::default();
            let letters = &value["textStyle"]["encodedAttributes"];
            let css = if letters.is_object() { self.words_of(letters) } else { self.box_of(value) };
            for u in [StyleUse::Text, StyleUse::Fill, StyleUse::Effect] {
                let says = part(u, &css);
                if says.is_empty() {
                    continue;
                }
                let style = make_style(&mut self.d, u, name, &says);
                made.made.push((u, style, says))
            }
            self.shared.insert(id, made);
        }
    }
    /// What a layer style says, as a box has it.
    fn box_of(&self, style: &Value) -> String {
        let mut css = Css::default();
        self.fills(style, [100.0; 2], &mut css);
        self.effects(style, Body::Box, vec![], &mut css);
        css.0
    }
    fn words_of(&self, letters: &Value) -> String {
        let mut css = Css::default();
        self.letters(letters, &mut css);
        css.0
    }

    /// Has a layer use its shared style, for each part it left as the style says.
    pub fn share(&mut self, n: &Value, at: Id) {
        let Some(shared) = self.shared.get(word(n, "sharedStyleID")) else { return };
        let words = word(n, "_class") == "text";
        let own = &n["style"];
        let same: Vec<(StyleUse, Id)> = shared
            .made
            .iter()
            .filter(|(u, _, says)| match u {
                StyleUse::Text => {
                    let runs = runs(n);
                    words && part(*u, &self.words_of(main(&runs))) == *says
                }
                _ if words => false,
                // Lines of more than one are written as shadows.
                StyleUse::Effect if borders(own).len() > 1 => false,
                _ => part(*u, &self.box_of(own)) == *says,
            })
            .map(|m| (m.0, m.1))
            .collect();
        for (u, style) in same {
            use_style(&mut self.d, at, u, Some(style))
        }
    }
}
