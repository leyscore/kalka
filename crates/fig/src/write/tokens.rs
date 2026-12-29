// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Variables and shared styles, and the links layers have to them.
use super::Writer;
use super::layer::Made;
use super::rec::{Rec, rec};
use crate::kiwi::Guid;
use kalka_doc::{Id, Name, name};
use kalka_parts::styles::{StyleUse, style_kind, style_named, style_used};
use kalka_parts::variables::{Collection, Variable, VariableKind, number_of};
use kalka_style::props;
use kalka_style::value::variable;

/// The fields a variable can be offered for: a file may say others.
const SCOPES: [&str; 23] = [
    "ALL_SCOPES", "TEXT_CONTENT", "CORNER_RADIUS", "WIDTH_HEIGHT", "GAP", "ALL_FILLS", "FRAME_FILL", "SHAPE_FILL", "TEXT_FILL", "STROKE", "STROKE_FLOAT", "EFFECT_FLOAT", "EFFECT_COLOR", "OPACITY", "FONT_STYLE", "FONT_FAMILY",
    "FONT_SIZE", "LINE_HEIGHT", "LETTER_SPACING", "PARAGRAPH_SPACING", "PARAGRAPH_INDENT", "FONT_VARIATIONS", "TRANSFORM",
];

fn kind(v: &Variable) -> &'static str {
    match v.kind {
        VariableKind::Color => "COLOR",
        VariableKind::Number => "FLOAT",
        VariableKind::Text => "STRING",
        VariableKind::Flag => "BOOLEAN",
    }
}

impl Writer<'_> {
    fn variable(&self, prop: &str) -> Option<&Variable> {
        let (c, v) = *self.by_prop.get(prop)?;
        self.vars.collections.get(c)?.variables.get(v)
    }
    /// What says that a field follows a custom property, if that is a variable.
    pub fn alias(&self, prop: &str) -> Option<Rec> {
        let v = self.variable(prop)?;
        let to = self.ids.of(&v.id)?;
        Some(rec! { "value": rec! { "alias": rec! { "guid": to } }, "dataType": "ALIAS", "resolvedDataType": kind(v) })
    }
    pub fn tie(&self, r: &mut Rec, field: &'static str, prop: Option<&str>) {
        if let Some(a) = prop.and_then(|p| self.alias(p)) {
            r.put(field, a)
        }
    }

    /// The styles a layer uses, and the modes it picks for what it holds.
    pub fn uses(&self, id: Id, r: &mut Rec) {
        let d = self.d;
        if d.attr(id, name::KALKA_PROPS).contains("StyleId") {
            for (u, link) in StyleUse::ALL.into_iter().zip(["styleIdForFill", "styleIdForStrokeFill", "styleIdForText", "styleIdForEffect", "styleIdForGrid"]) {
                if let Some(to) = style_used(d, id, u).and_then(|s| style_named(d, &s)).and_then(|s| self.ids.layer(s)) {
                    r.put(link, rec! { "guid": to })
                }
            }
        }
        let modes: Vec<Rec> = self
            .switches
            .iter()
            .filter_map(|(c, switch, words)| {
                let word = d.node(id).attr(*switch)?;
                let c = &self.vars.collections[*c];
                let mode = c.modes.get(words.iter().position(|w| w == word)?)?;
                Some(rec! { "variableSetID": rec! { "guid": self.ids.of(&c.id)? }, "variableModeID": self.ids.of(&mode.id)? })
            })
            .collect();
        if !modes.is_empty() {
            r.put("variableModeBySetMap", rec! { "entries": modes })
        }
    }

    /// Makes a style's layer its definition.
    pub fn define_style(&mut self, id: Id) {
        let d = self.d;
        let (Some(k), Some(m)) = (style_kind(d, id), self.made.get_mut(&id)) else { return };
        let r = &mut m.rec;
        r.put("type", if k == "TEXT" { "TEXT" } else { "ROUNDED_RECTANGLE" });
        r.put("styleType", k);
        r.put("key", kalka_files::sha1_hex(d.attr(id, name::KALKA_ID).as_bytes()));
        r.put("visible", true);
        if let Some(note) = props::member(d, id, "symbolDescription").and_then(|v| v.as_str().map(String::from)) {
            r.put("description", note)
        }
        m.kids.clear()
    }

    /// The collections and what they hold, those that `wanted` asks for.
    pub fn tokens(&self, wanted: &dyn Fn(Guid) -> bool) -> Vec<(Guid, Made)> {
        let mut out = vec![];
        for c in &self.vars.collections {
            let Some(set) = self.ids.of(&c.id) else { continue };
            let vars: Vec<(Guid, Made)> = c.variables.iter().enumerate().filter_map(|(i, v)| Some((i, v, self.ids.of(&v.id).filter(|g| wanted(*g))?))).map(|(i, v, g)| (g, Made { rec: self.token(c, set, v, super::order(i, c.variables.len())), kids: vec![] })).collect();
            if vars.is_empty() && !wanted(set) {
                continue;
            }
            // Figma takes the first mode for the usual one.
            let order = |i: usize| if i == c.default_mode { 0 } else if i < c.default_mode { i + 1 } else { i };
            let mut modes: Vec<(usize, Rec)> = c.modes.iter().enumerate().filter_map(|(i, m)| Some((order(i), rec! { "id": self.ids.of(&m.id)?, "name": m.name.clone(), "sortPosition": super::order(order(i), c.modes.len()) }))).collect();
            modes.sort_by_key(|m| m.0);
            let mut r = rec! {
                "type": "VARIABLE_SET", "name": c.name.clone(), "variableSetModes": modes.into_iter().map(|m| m.1).collect::<Vec<_>>(),
                "key": kalka_files::sha1_hex(c.id.as_bytes()), "isPublishable": true,
            };
            if !c.attribute.is_empty() {
                r.put("pluginData", vec![rec! { "pluginID": "kalka", "key": "modeAttribute", "value": c.attribute.clone() }])
            }
            out.push((set, Made { rec: r, kids: vec![] }));
            out.extend(vars)
        }
        out
    }

    fn token(&self, c: &Collection, set: Guid, v: &Variable, place: String) -> Rec {
        let mut unit = "";
        let mut values = vec![];
        for (i, m) in c.modes.iter().enumerate() {
            let css = v.values.get(i).map_or("", |s| s.trim());
            let (Some(mode), false) = (self.ids.of(&m.id), css.is_empty()) else { continue };
            let data = if let Some(a) = variable(css).and_then(|p| self.alias(p)) {
                a
            } else {
                let worth = match v.kind {
                    VariableKind::Color => {
                        let shown = self.d.solve(self.d.pages()[0].body, css);
                        let Some(color) = kalka_style::Rgba::parse(&shown).or_else(|| kalka_export::ground::color(&shown)) else { continue };
                        rec! { "colorValue": super::paint::color(color) }
                    }
                    VariableKind::Number => {
                        let (n, u) = match number_of(css) {
                            // Its fields are in pixels there.
                            Some((n, "rem")) => (n * 16.0, "px"),
                            Some(x) => x,
                            None => match v.came_to.get(css) {
                                Some(n) => (*n, "px"),
                                None => continue,
                            },
                        };
                        if unit.is_empty() || n != 0.0 && u != "px" {
                            unit = if u.is_empty() { "none" } else { u }
                        }
                        rec! { "floatValue": n }
                    }
                    VariableKind::Text => rec! { "textValue": kalka_style::letters::unquoted(css) },
                    VariableKind::Flag => rec! { "boolValue": matches!(css, "true" | "1") },
                };
                rec! { "value": worth, "dataType": kind(v), "resolvedDataType": kind(v) }
            };
            values.push(rec! { "modeID": mode, "variableData": data })
        }
        let scopes: Vec<&str> = v.scopes.iter().filter_map(|s| SCOPES.into_iter().find(|k| k == s)).collect();
        let mut r = rec! {
            "type": "VARIABLE", "name": v.name.clone(), "variableSetID": rec! { "guid": set }, "variableResolvedType": kind(v),
            "variableDataValues": rec! { "entries": values }, "variableScopes": if scopes.is_empty() { vec!["ALL_SCOPES"] } else { scopes },
            "key": kalka_files::sha1_hex(v.id.as_bytes()), "sortPosition": place, "isPublishable": !v.hidden,
        };
        if !v.description.is_empty() {
            r.put("description", v.description.clone())
        }
        if !matches!(unit, "" | "px") {
            r.put("pluginData", vec![rec! { "pluginID": "kalka", "key": "token", "value": serde_json::json!({ "unit": unit }).to_string() }])
        }
        r
    }
}

/// The attribute that picks a mode of each collection, and what it says for each.
pub fn switches(all: &[Collection]) -> Vec<(usize, Name, Vec<String>)> {
    all.iter().enumerate().filter(|c| c.1.modes.len() > 1).map(|(i, c)| (i, Name::of(&c.switch()), c.words())).collect()
}
