// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layout guides of a frame, as people set them: squares, columns or rows. The canvas draws them from
//! what this writes, `layoutGrids` of the layer's props.
use crate::{Rgba, props};
use kalka_doc::{Doc, Id};
use serde_json::Value;

const KEY: &str = "layoutGrids";
/// The count the files write for as many as there is room for.
const FITTING: f32 = 2_147_483_647.0;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Pattern {
    Grid,
    Columns,
    Rows,
}
impl Pattern {
    pub const ALL: [Pattern; 3] = [Pattern::Grid, Pattern::Columns, Pattern::Rows];
    pub fn name(self) -> &'static str {
        ["Grid", "Columns", "Rows"][self as usize]
    }
}
/// Where columns or rows gather along the side.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Gather {
    Start,
    Center,
    End,
    Stretch,
}
impl Gather {
    pub const ALL: [Gather; 4] = [Gather::Start, Gather::Center, Gather::End, Gather::Stretch];
    const WORDS: [&str; 4] = ["MIN", "CENTER", "MAX", "STRETCH"];
    pub fn name(self, rows: bool) -> &'static str {
        if rows { ["Top", "Center", "Bottom", "Stretch"][self as usize] } else { ["Left", "Center", "Right", "Stretch"][self as usize] }
    }
}

#[derive(Clone, PartialEq, Debug)]
pub struct LayoutGuide {
    pub pattern: Pattern,
    pub gather: Gather,
    pub shown: bool,
    pub color: Rgba,
    /// `None`: as many as there is room for.
    pub count: Option<f32>,
    /// A side of the squares, or how wide a column is.
    pub size: f32,
    pub offset: f32,
    pub gutter: f32,
    /// What the file said, with what is not known here.
    raw: props::Members,
}
impl Default for LayoutGuide {
    fn default() -> Self {
        LayoutGuide { pattern: Pattern::Grid, gather: Gather::Stretch, shown: true, color: Rgba::of(0xff00_001a), count: Some(5.0), size: 10.0, offset: 0.0, gutter: 20.0, raw: Default::default() }
    }
}
impl LayoutGuide {
    fn read(v: &Value) -> LayoutGuide {
        let raw = v.as_object().cloned().unwrap_or_default();
        let text = |k| props::text_of(&raw, k);
        let num = |k, other| props::num_of(raw.get(k), other);
        let pattern = match text("pattern") {
            "GRID" => Pattern::Grid,
            "COLUMNS" => Pattern::Columns,
            "ROWS" => Pattern::Rows,
            _ if text("axis") == "Y" => Pattern::Rows,
            _ => Pattern::Columns,
        };
        let gather = ["alignment", "type"].into_iter().find_map(|k| Gather::WORDS.iter().position(|w| *w == text(k)));
        let count = ["count", "numSections"].into_iter().find_map(|k| raw.get(k));
        LayoutGuide {
            pattern,
            gather: gather.map_or(Gather::Stretch, |i| Gather::ALL[i]),
            shown: raw.get("visible") != Some(&Value::Bool(false)),
            color: props::color_of(raw.get("color"), Rgba::of(0xff00_001a)),
            count: match count {
                Some(Value::Null) => None,
                v => Some(props::num_of(v, 1.0)).filter(|n| *n < FITTING),
            },
            size: num("sectionSize", if pattern == Pattern::Grid { 10.0 } else { 0.0 }),
            offset: num("offset", 0.0),
            gutter: num("gutterSize", 0.0),
            raw,
        }
    }
    fn write(&self) -> Value {
        let mut m = self.raw.clone();
        // An older name of the same.
        m.remove("numSections");
        let gather = Gather::WORDS[self.gather as usize];
        let all: [(&str, Value); 10] = [
            ("visible", self.shown.into()),
            ("color", props::color(self.color)),
            ("pattern", ["GRID", "COLUMNS", "ROWS"][self.pattern as usize].into()),
            ("axis", if self.pattern == Pattern::Rows { "Y" } else { "X" }.into()),
            ("alignment", gather.into()),
            ("type", gather.into()),
            ("count", self.count.map_or(2_147_483_647i64.into(), props::num)),
            ("gutterSize", props::num(self.gutter)),
            ("offset", props::num(self.offset)),
            ("sectionSize", props::num(self.size)),
        ];
        m.extend(all.into_iter().map(|(k, v)| (k.to_string(), v)));
        Value::Object(m)
    }
    pub fn set_pattern(&mut self, to: Pattern) {
        self.pattern = to;
        if to == Pattern::Grid {
            if self.size <= 0.0 {
                self.size = 10.0
            }
        } else if self.count.is_none_or(|n| n <= 1.0) {
            self.count = Some(5.0)
        }
    }
    /// Stretched columns need a number of them.
    pub fn set_gather(&mut self, to: Gather) {
        self.gather = to;
        if to == Gather::Stretch && self.count.is_none() {
            self.count = Some(5.0)
        }
    }
    /// The size is worked out from the frame's.
    pub fn is_stretched(&self) -> bool {
        self.pattern != Pattern::Grid && self.gather == Gather::Stretch
    }
}

pub fn guides(d: &Doc, id: Id) -> Vec<LayoutGuide> {
    match props::member(d, id, KEY) {
        Some(Value::Array(v)) => v.iter().map(LayoutGuide::read).collect(),
        _ => vec![],
    }
}
pub fn set_guides(d: &mut Doc, id: Id, to: &[LayoutGuide]) {
    let v = (!to.is_empty()).then(|| Value::Array(to.iter().map(LayoutGuide::write).collect()));
    props::set(d, id, [(KEY, v)])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_guide_keeps_what_it_does_not_know() {
        let was = serde_json::json!({"pattern": "COLUMNS", "type": "MIN", "numSections": null, "sectionSize": 40, "styleId": "7"});
        let g = LayoutGuide::read(&was);
        assert_eq!((g.pattern, g.gather, g.count, g.size), (Pattern::Columns, Gather::Start, None, 40.0));
        let now = g.write();
        assert_eq!((&now["styleId"], &now["count"], &now["alignment"]), (&"7".into(), &2_147_483_647i64.into(), &"MIN".into()));
        assert!(now.get("numSections").is_none());
        let again = LayoutGuide::read(&now);
        assert_eq!((again.count, again.color), (None, g.color));
    }

    #[test]
    fn columns_have_a_number_when_they_need_one() {
        let mut g = LayoutGuide { count: Some(1.0), ..Default::default() };
        g.set_pattern(Pattern::Rows);
        assert_eq!(g.count, Some(5.0));
        g.set_gather(Gather::End);
        g.count = None;
        g.set_gather(Gather::Stretch);
        assert_eq!(g.count, Some(5.0));
    }
}
