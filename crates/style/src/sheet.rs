// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a layer's style says with the document's classes and variables, which [`Doc`] reads.
use crate::value;
use kalka_doc::{Doc, Id, Sheet};
use std::borrow::Cow;
use std::sync::Arc;

/// Tells which sheets something was read from.
#[derive(Default)]
pub struct Rules {
    from: Vec<Arc<str>>,
}

impl Rules {
    pub fn read(sheets: &[Sheet]) -> Rules {
        Rules { from: sheets.iter().map(|s| s.css.clone()).collect() }
    }
    /// Whether the document still has these sheets.
    pub fn is_of(&self, d: &Doc) -> bool {
        self.from.len() == d.shown_sheets().len() && self.from.iter().zip(d.shown_sheets()).all(|(a, b)| Arc::ptr_eq(a, &b.css))
    }
}

/// Reads what layers say.
#[derive(Clone, Copy)]
pub struct Said<'a> {
    pub doc: &'a Doc,
    pub rules: &'a Rules,
}

static NO_RULES: Rules = Rules { from: vec![] };

impl<'a> Said<'a> {
    pub fn of(doc: &'a Doc) -> Said<'a> {
        Said { doc, rules: &NO_RULES }
    }
    /// As written in the layer's own style, `""` when it says nothing.
    pub fn own(&self, id: Id, name: &str) -> &'a str {
        self.doc.style(id, name)
    }
    /// The last of some properties the layer says, or else its classes, as written: a shorthand and
    /// what it covers are asked together.
    pub fn last(&self, id: Id, names: &[&str]) -> Option<(&'a str, &'a str)> {
        self.doc.last_look(id, names)
    }
    /// A value with its variables replaced by what they are for a layer.
    pub fn solve<'v>(&self, id: Id, v: &'v str) -> Cow<'v, str> {
        self.doc.solve(id, v)
    }
    /// A property of the layer or of its classes, as written.
    pub fn raw(&self, id: Id, name: &str) -> &'a str {
        self.last(id, &[name]).map_or("", |d| d.1)
    }
    /// A property of the layer or of its classes, variables replaced; `""` when neither says it.
    pub fn get(&self, id: Id, name: &str) -> Cow<'a, str> {
        self.solve(id, self.raw(id, name))
    }
    /// A property that a layer takes from what holds it.
    pub fn inherited(&self, id: Id, name: &str) -> Cow<'a, str> {
        self.doc.up(id).map(|i| self.get(i, name)).find(|v| !matches!(&**v, "" | "inherit")).unwrap_or_default()
    }
    /// The variable a property is, alone.
    pub fn follows(&self, id: Id, name: &str) -> Option<&'a str> {
        value::variable(self.raw(id, name))
    }
    /// The four of a property with a shorthand, in its order: a side is what is said last.
    pub fn four(&self, id: Id, short: &str, sides: &[&str; 4], pairs: Option<&[&str; 2]>) -> [f32; 4] {
        std::array::from_fn(|i| {
            // `padding-block` is the top and the bottom, `padding-inline` the left and the right.
            let pair = pairs.map_or("", |p| p[i % 2]);
            let Some((n, v)) = self.last(id, &[short, pair, sides[i]]) else { return 0.0 };
            let v = self.solve(id, v);
            side(n, &v, i, sides, pair).and_then(value::px).unwrap_or(0.0)
        })
    }
    /// The variables these four are, each alone.
    pub fn four_follow(&self, id: Id, short: &str, sides: &[&str; 4], pairs: Option<&[&str; 2]>) -> [Option<&'a str>; 4] {
        std::array::from_fn(|i| {
            let pair = pairs.map_or("", |p| p[i % 2]);
            let (n, v) = self.last(id, &[short, pair, sides[i]])?;
            side(n, v, i, sides, pair).and_then(value::variable)
        })
    }
}

/// What a property says of a side: `n` is the side itself, a pair of them or all four.
fn side<'v>(n: &str, v: &'v str, i: usize, sides: &[&str; 4], pair: &str) -> Option<&'v str> {
    let w: Vec<&str> = value::words(v.split('/').next().unwrap_or("")).collect();
    let of = |k: usize| w.get(k).copied();
    if n == sides[i] {
        of(0)
    } else if n == pair {
        if i == 1 || i == 2 { of(1).or(of(0)) } else { of(0) }
    } else {
        of(i).or_else(|| of(i.saturating_sub(2))).or(of(0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_layer_says_its_style_then_its_classes() {
        let mut d = Doc::new();
        d.read_sheet("a.css", "/* .x{color:red} */ :root{--a: 4px;--b:var(--a);--c:var(--d);--d:var(--c)} .card, .big { padding: var(--b) 8px; color: blue } @media print { .card { color: red } } .card:hover{color:red}");
        let (page, _) = d.read_page("<body><div class='card' style='padding-left: 1px'><p>x</p></div></body>");
        let r = Rules::read(d.sheets());
        assert!(r.is_of(&d));
        let s = Said { doc: &d, rules: &r };
        let card = d.layers(page).next().unwrap();
        let p = d.layers(card).next().unwrap();
        assert_eq!(s.get(card, "color"), "blue");
        assert_eq!(s.inherited(p, "color"), "blue");
        assert_eq!(s.four(card, "padding", &["padding-top", "padding-right", "padding-bottom", "padding-left"], None), [4.0, 8.0, 4.0, 1.0]);
        assert_eq!(s.solve(p, "var(--no, 3px) 1px"), "3px 1px");
        assert!(s.solve(p, "var(--c)").contains("var("));
        d.read_sheet("a.css", "");
        assert!(!r.is_of(&d));
    }
}
