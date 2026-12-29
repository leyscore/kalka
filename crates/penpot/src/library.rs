// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a file shares between its layers: its colours and its tokens, as variables, and the styles of its texts.
use crate::css::{Css, color, n4, rgba};
use crate::{Penpot, text};
use kalka_doc::Id;
use kalka_foreign::{items, make_style, only, word};
use kalka_parts::styles::{StyleUse, use_style};
use kalka_parts::variables::sets::plain;
use kalka_parts::variables::{VariableKind, Variables, number_of, resolve, unquoted};
use kalka_style::color::Rgba;
use serde_json::{Value, json};
use std::collections::HashMap;

/// The variables the tokens in use became, by the file and the name of each: the property, and what it is worth.
#[derive(Default)]
pub struct Tokens {
    all: HashMap<(String, String), (String, String)>,
    /// Those that say several things of a text at once, still to be made styles.
    texts: Vec<(String, String, Value)>,
    styles: HashMap<(String, String), (Id, String)>,
}

/// A name with its groups: `Path / Name` as `Path/Name`.
pub fn full_name(v: &Value) -> String {
    let parts = word(v, "path").split('/').chain([word(v, "name")]);
    parts.map(str::trim).filter(|p| !p.is_empty()).collect::<Vec<_>>().join("/")
}
/// Token names with the dots a file has between their groups.
fn dotted(name: &str) -> String {
    name.replace('/', ".")
}

/// Whether two values of CSS are the same thing said twice.
fn is_same(a: &str, b: &str) -> bool {
    if a == b || unquoted(a) == unquoted(b) {
        return true;
    }
    if let (Some(a), Some(b)) = (number_of(a), number_of(b)) {
        return a.1 == b.1 && (a.0 - b.0).abs() < 0.011;
    }
    match (Rgba::parse(a), Rgba::parse(b)) {
        (Some(a), Some(b)) => [a.r - b.r, a.g - b.g, a.b - b.b, a.a - b.a].iter().all(|d| d.abs() < 0.004),
        _ => false,
    }
}

impl<'f> Penpot<'f> {
    pub fn read_colors(&mut self, all: &'f [(&'f str, Value)]) {
        let plain: Vec<(&(&str, Value), String)> = all.iter().filter(|c| c.1["color"].is_string()).map(|c| (c, full_name(&c.1))).filter(|c| !c.1.is_empty()).collect();
        if !plain.is_empty() {
            let mut v = Variables::of(&self.d);
            v.add_collection(&mut self.d, "Colors");
            let mut made = vec![];
            for ((f, c), name) in plain {
                let is = rgba(&c["color"], &c["opacity"]);
                made.push(((*f, word(c, "id")), v.add(&mut self.d, 0, &name, VariableKind::Color, &color(is)), is))
            }
            v.save(&mut self.d, "Open");
            for (at, id, is) in made {
                if let Some(x) = v.get(&id) {
                    self.colors.insert(at, (format!("var({})", x.prop), is));
                }
            }
        }
        // No variable is a gradient: those are styles.
        self.d.begin("Open");
        for (_, c) in all.iter().filter(|c| c.1["gradient"].is_object()) {
            let says = self.gradient(&json!({ "fillColorGradient": c["gradient"], "fillOpacity": c["opacity"] }), [100.0; 2]);
            make_style(&mut self.d, StyleUse::Fill, &full_name(c), &format!("background-image: {says}"));
        }
        self.d.commit()
    }

    /// The part of a text's look that its style is about.
    fn style_of(&self, letters: &Value) -> String {
        let mut css = Css::default();
        self.letters(&Value::Null, letters, &mut css);
        only(&css.0, |k| k != "color")
    }
    pub fn read_typographies(&mut self, all: &'f [(&'f str, Value)]) {
        for (f, t) in all {
            let says = self.style_of(t);
            if !says.is_empty() {
                let style = make_style(&mut self.d, StyleUse::Text, &full_name(t), &says);
                self.typographies.insert((f, word(t, "id")), (style, says));
            }
        }
        for (f, name, t) in std::mem::take(&mut self.tokens.texts) {
            let says = self.style_of(&t);
            if !says.is_empty() {
                let style = make_style(&mut self.d, StyleUse::Text, &name.replace('.', "/"), &says);
                self.tokens.styles.insert((f, name), (style, says));
            }
        }
    }
    /// Has a text use its style, when it still looks as the style says.
    pub fn share(&mut self, page: usize, n: &Value, at: Id) {
        let run = text::main(n);
        let token = (self.pages[page].file.clone(), word(&n["appliedTokens"], "typography").to_string());
        let named = self.typographies.get(&(word(run, "typographyRefFile"), word(run, "typographyRefId"))).or_else(|| self.tokens.styles.get(&token));
        if let Some((style, says)) = named
            && self.style_of(run) == *says
        {
            let style = *style;
            use_style(&mut self.d, at, StyleUse::Text, Some(style))
        }
    }

    // ---- tokens

    pub fn read_tokens(&mut self, all: &'f [(&'f str, Value)]) {
        for (file, tokens) in all {
            let (told, places) = plain(tokens);
            let Some(collections) = Variables::read_file(&told.to_string()) else { continue };
            let mut v = Variables::of(&self.d);
            v.take_in(&mut self.d, &collections, true);
            for p in places.iter().filter(|p| p.on) {
                // The design shows the sets the file has on.
                if let Some(c) = v.collections.iter_mut().find(|c| c.name == p.collection)
                    && let Some(m) = c.modes.iter().position(|m| m.name == p.mode)
                {
                    (c.default_mode, c.shown) = (m, m)
                }
            }
            v.save(&mut self.d, "Open");
            let worth = v.shown();
            // Of those of one name, the last set in use says what it is, else a set that is not.
            let mut found: HashMap<String, (String, String)> = HashMap::new();
            for p in places.iter().filter(|p| !p.on).chain(places.iter().filter(|p| p.on)) {
                let Some(c) = v.collections.iter().find(|c| c.name == p.collection) else { continue };
                for x in c.variables.iter().filter(|x| !c.value(x, c.shown).is_empty()) {
                    found.insert(dotted(&x.name), (format!("var({})", x.prop), resolve(c.value(x, c.shown), &worth)));
                }
            }
            // Those of texts, with what they refer to put in.
            let on = items(&tokens["$metadata"]["activeSets"]);
            let sets = || items(&tokens["$metadata"]["tokenSetOrder"]).iter();
            for set in sets().filter(|s| !on.contains(s)).chain(sets().filter(|s| on.contains(s))).filter_map(Value::as_str) {
                let mut todo = vec![(String::new(), &tokens[set], 0)];
                while let Some((path, v, depth)) = todo.pop() {
                    let Some(o) = v.as_object().filter(|_| depth < 32) else { continue };
                    if word(v, "$type") == "typography" && v["$value"].is_object() {
                        self.tokens.texts.retain(|t| t.0 != *file || t.1 != path);
                        let said = |k: &str| -> Value {
                            let own = &v["$value"][k];
                            let own = own.as_array().map_or(own, |a| a.first().unwrap_or(&Value::Null));
                            let s = own.as_str().map(String::from).or_else(|| own.as_f64().map(n4)).unwrap_or_default();
                            let to = s.strip_prefix('{').and_then(|s| s.strip_suffix('}')).map(|s| found.get(s).map_or(String::new(), |f| f.1.clone())).unwrap_or(s);
                            unquoted(to.trim_end_matches("px")).into()
                        };
                        let weight = said("fontWeights");
                        let letters = json!({
                            "fontFamily": said("fontFamilies"), "fontSize": said("fontSizes"), "fontWeight": weight_of(weight.as_str().unwrap_or("")), "lineHeight": said(if v["$value"]["lineHeights"].is_null() { "lineHeight" } else { "lineHeights" }),
                            "letterSpacing": said("letterSpacing"), "textTransform": said("textCase"), "textDecoration": said("textDecoration"),
                        });
                        self.tokens.texts.push((file.to_string(), path, letters));
                        continue;
                    }
                    todo.extend(o.iter().filter(|k| !k.0.starts_with('$')).map(|(k, v)| (if path.is_empty() { k.clone() } else { format!("{path}.{k}") }, v, depth + 1)))
                }
            }
            for (name, (var, is)) in found {
                self.tokens.all.insert((file.to_string(), name), (var, is));
            }
        }
    }

    /// The variable of the token a layer has for one of its values, when it is worth that; else the value.
    pub fn token(&self, n: &Value, key: &str, css: &str) -> String {
        let name = word(&n["appliedTokens"], key);
        if name.is_empty() {
            return css.into();
        }
        let at = (self.pages[self.page].file.clone(), name.to_string());
        // The tokens of a library go with its components.
        let found = self.tokens.all.get(&at).or_else(|| self.tokens.all.iter().find(|t| t.0.1 == name).map(|t| t.1));
        match found {
            Some((var, is)) if is_same(is, css) => var.clone(),
            _ => css.into(),
        }
    }
}
/// A weight by its number, or by its name.
pub fn weight_of(s: &str) -> Value {
    if s.parse::<f64>().is_ok() {
        return s.into();
    }
    let s = s.to_ascii_lowercase();
    const NAMES: [(&str, u32); 8] = [("extrabold", 800), ("semibold", 600), ("extralight", 200), ("thin", 100), ("light", 300), ("medium", 500), ("black", 900), ("bold", 700)];
    NAMES.iter().find(|n| s.replace([' ', '-'], "").contains(n.0)).map_or(400, |n| n.1).into()
}
