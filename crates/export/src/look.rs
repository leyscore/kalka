// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a layer's own style and its classes say together, each property once: the form the writers work on.
use crate::sheet::{self, Asks, Decl, Item};
use crate::{Read, Root};
use kalka_doc::{Doc, Id, Kind, Sheet, decls, name};
use kalka_style::{Rgba, Rules, value};
use std::borrow::Cow;
use std::collections::HashMap;

pub const SIDES: [&str; 4] = ["top", "right", "bottom", "left"];
pub const CORNERS: [&str; 4] = ["top-left", "top-right", "bottom-right", "bottom-left"];

/// Declarations, a property at most once, shorthands such as `padding` written as their sides.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Look(pub Vec<Decl>);

impl Look {
    pub fn of(css: &str) -> Look {
        let mut out = Look::default();
        out.say(css, &mut vec![]);
        out
    }
    /// What a property says, `""` for nothing.
    pub fn get(&self, name: &str) -> &str {
        self.0.iter().find(|d| d.0 == name).map_or("", |d| &d.1)
    }
    pub fn has(&self, name: &str) -> bool {
        self.0.iter().any(|d| d.0 == name)
    }
    /// The last one said wins, at the place it was said.
    pub fn put(&mut self, name: &str, value: impl Into<String>) {
        self.0.retain(|d| d.0 != name);
        self.0.push((name.into(), value.into()))
    }
    pub fn take(&mut self, name: &str) -> String {
        match self.0.iter().position(|d| d.0 == name) {
            Some(i) => self.0.remove(i).1,
            None => String::new(),
        }
    }
    pub fn four(&self, names: &[String; 4]) -> [&str; 4] {
        std::array::from_fn(|i| self.get(&names[i]))
    }

    /// Adds what some CSS says, `!important` before anything else.
    fn say(&mut self, css: &str, forced: &mut Vec<String>) {
        for (n, v) in decls(css) {
            let plain = v.rsplit_once('!').filter(|p| p.1.trim().eq_ignore_ascii_case("important")).map(|p| p.0.trim());
            let mut parts = vec![];
            longhands(n, plain.unwrap_or(v), &mut parts);
            for (n, v) in parts {
                if plain.is_some() {
                    forced.push(n.clone())
                } else if forced.contains(&n) {
                    continue;
                }
                // A shorthand sets back what it does not say.
                match n.as_str() {
                    "background" => self.0.retain(|d| !d.0.starts_with("background")),
                    "font" => self.0.retain(|d| !d.0.starts_with("font-") && d.0 != "line-height"),
                    "flex" => self.0.retain(|d| !matches!(d.0.as_str(), "flex-grow" | "flex-shrink" | "flex-basis")),
                    _ => {}
                }
                self.put(&n, v)
            }
        }
    }

    /// The same with sides that agree said once, as people write it.
    pub fn compact(mut self) -> Look {
        for (whole, names) in fours() {
            let v = self.four(&names);
            if v.iter().any(|v| v.is_empty()) {
                continue;
            }
            let said = match v {
                [t, r, b, l] if r != l => format!("{t} {r} {b} {l}"),
                [t, r, b, _] if t != b => format!("{t} {r} {b}"),
                [t, r, ..] if t != r => format!("{t} {r}"),
                [t, ..] => t.into(),
            };
            self.replace(&names.each_ref().map(|n| n.as_str()), whole, said)
        }
        let line = ["border-width", "border-style", "border-color"].map(|n| self.get(n));
        if line.iter().all(|v| value::words(v).count() == 1) {
            let said = line.join(" ");
            self.replace(&["border-width", "border-style", "border-color"], "border", said)
        }
        for (a, b, whole) in [("row-gap", "column-gap", "gap"), ("overflow-x", "overflow-y", "overflow")] {
            let (x, y) = (self.get(a), self.get(b));
            if !x.is_empty() && !y.is_empty() {
                let said = if x == y { x.to_string() } else { format!("{x} {y}") };
                self.replace(&[a, b], whole, said)
            }
        }
        self.no_empty_ground();
        self
    }
    /// A colour needs no `background-image: none` beside it, nor a picture a transparent colour.
    pub(crate) fn no_empty_ground(&mut self) {
        if self.get("background-image") == "none" && self.has("background-color") {
            self.take("background-image");
        }
        if self.get("background-color") == "transparent" && self.has("background-image") {
            self.take("background-color");
        }
    }
    /// Puts one declaration where the first of several was.
    fn replace(&mut self, names: &[&str], whole: &str, said: String) {
        let at = self.0.iter().position(|d| names.contains(&d.0.as_str())).unwrap_or(self.0.len());
        self.0.retain(|d| !names.contains(&d.0.as_str()));
        self.0.insert(at.min(self.0.len()), (whole.into(), said))
    }
}

/// Properties with one value for each side or corner, each with its shorthand.
pub fn fours() -> [(&'static str, [String; 4]); 6] {
    [
        ("padding", SIDES.map(|s| format!("padding-{s}"))),
        ("margin", SIDES.map(|s| format!("margin-{s}"))),
        ("border-width", SIDES.map(|s| format!("border-{s}-width"))),
        ("border-style", SIDES.map(|s| format!("border-{s}-style"))),
        ("border-color", SIDES.map(|s| format!("border-{s}-color"))),
        ("border-radius", CORNERS.map(|s| format!("border-{s}-radius"))),
    ]
}

/// A shorthand as what it stands for; anything else as it is. One with a variable in it that may hold
/// several values is left whole.
fn longhands(n: &str, v: &str, out: &mut Vec<Decl>) {
    let from = out.len();
    let w: Vec<&str> = value::words(v).collect();
    let sure = !v.contains("var(") || w.len() == 1;
    let mut say = |n: &str, v: &str| out.push((n.into(), v.into()));
    let four = |i: usize| w.get(i).or(w.get(i.saturating_sub(2))).unwrap_or(&w[0]);
    match n {
        "padding" | "margin" | "border-width" | "border-style" | "border-color" if (1..=4).contains(&w.len()) && (sure || n == "border-color") => {
            for (i, s) in SIDES.iter().enumerate() {
                say(&n.split_once('-').map_or(format!("{n}-{s}"), |(b, k)| format!("{b}-{s}-{k}")), four(i))
            }
        }
        "inset" if (1..=4).contains(&w.len()) && sure => SIDES.iter().enumerate().for_each(|(i, s)| say(s, four(i))),
        "border-radius" if (1..=4).contains(&w.len()) && sure && !v.contains('/') => CORNERS.iter().enumerate().for_each(|(i, s)| say(&format!("border-{s}-radius"), four(i))),
        "padding-inline" | "margin-inline" | "padding-block" | "margin-block" if (1..=2).contains(&w.len()) && sure => {
            let (name, axis) = n.split_once('-').expect("the pattern has one");
            let (a, b) = if axis == "inline" { ("left", "right") } else { ("top", "bottom") };
            say(&format!("{name}-{a}"), w[0]);
            say(&format!("{name}-{b}"), w[w.len() - 1])
        }
        "gap" | "grid-gap" if (1..=2).contains(&w.len()) && sure => {
            say("row-gap", w[0]);
            say("column-gap", w[w.len() - 1])
        }
        "overflow" if (1..=2).contains(&w.len()) => {
            say("overflow-x", w[0]);
            say("overflow-y", w[w.len() - 1])
        }
        "flex-flow" if sure => {
            for w in &w {
                say(if w.contains("wrap") { "flex-wrap" } else { "flex-direction" }, w)
            }
        }
        "border" | "border-top" | "border-right" | "border-bottom" | "border-left" => {
            if let Some((width, style, color)) = line(v) {
                for s in SIDES.iter().filter(|s| n == "border" || n.ends_with(*s)) {
                    say(&format!("border-{s}-width"), width);
                    say(&format!("border-{s}-style"), style);
                    say(&format!("border-{s}-color"), color)
                }
            }
        }
        "background" => {
            if Rgba::parse(v).is_some() || value::variable(v).is_some_and(|n| n.contains("color")) {
                say("background-image", "none");
                say("background-color", v)
            } else if w.len() == 1 && v.contains("gradient(") && value::list(v).count() == 1 {
                say("background-color", "transparent");
                say("background-image", v)
            }
        }
        "text-decoration" if matches!(v, "none" | "underline" | "line-through") => say("text-decoration-line", v),
        _ => {}
    }
    if out.len() == from {
        out.push((n.into(), v.into()))
    }
}

/// The width, the style and the colour of a line such as `1px solid red`.
pub fn line(v: &str) -> Option<(&str, &str, &str)> {
    if v.starts_with("var(") {
        return None;
    }
    let (mut width, mut style, mut color) = ("medium", "none", "currentColor");
    for w in value::words(v) {
        match w {
            "solid" | "dashed" | "dotted" | "double" | "none" | "hidden" | "groove" | "ridge" | "inset" | "outset" => style = w,
            "thin" | "medium" | "thick" => width = w,
            _ if w.starts_with(|c: char| c.is_ascii_digit() || c == '.') || w.starts_with("calc(") => width = w,
            _ => color = w,
        }
    }
    if matches!(style, "none" | "hidden") {
        width = "0"
    }
    Some((width, style, color))
}

/// A length in pixels, `em` and `rem` counted; `None` for one that depends on something else.
pub fn length(v: &str, em: f32) -> Option<f32> {
    match value::number(v)? {
        (n, "px") => Some(n),
        (n, "rem") => Some(n * 16.0),
        (n, "em") => Some(n * em),
        (n, "pt") => Some(n * 4.0 / 3.0),
        (0.0, "") => Some(0.0),
        _ => None,
    }
}

/// What an element takes from the one it is in.
pub(crate) fn is_inherited(n: &str) -> bool {
    n.starts_with("--")
        || matches!(
            n,
            "color" | "cursor" | "direction" | "font" | "font-family" | "font-size" | "font-style" | "font-variant" | "font-feature-settings" | "font-variation-settings" | "font-weight" | "font-stretch"
                | "font-kerning" | "letter-spacing" | "line-height" | "list-style" | "text-align" | "text-indent" | "text-transform" | "text-wrap" | "white-space" | "word-spacing" | "word-break"
                | "overflow-wrap" | "hyphens" | "-webkit-font-smoothing" | "text-shadow"
        )
}
/// What places a layer in the one around it.
pub(crate) fn is_placing(n: &str) -> bool {
    n.starts_with("margin") || n.starts_with("grid-column") || n.starts_with("grid-row") || matches!(n, "position" | "z-index" | "float" | "clear" | "top" | "right" | "bottom" | "left" | "inset" | "flex" | "flex-grow" | "flex-shrink" | "flex-basis" | "order" | "align-self" | "justify-self" | "place-self" | "grid-area")
}

/// The size and the weight the canvas gives a title that says none.
pub fn title(tag: &str) -> Option<(&'static str, &'static str)> {
    Some(match tag {
        "h1" => ("32px", "700"),
        "h2" => ("24px", "700"),
        "h3" => ("18.72px", "700"),
        "h4" => ("16px", "700"),
        "h5" => ("13.28px", "700"),
        "h6" => ("10.72px", "700"),
        _ => return None,
    })
}

/// What a sheet says of one selector, a rule after the other.
pub fn rules_of(css: &str, selector: &str) -> Vec<String> {
    let of = |i| match i {
        Item::Rule { selector: s, body } if value::list(&s).any(|s| s == selector) => Some(body),
        _ => None,
    };
    sheet::read(css).into_iter().filter_map(of).collect()
}

/// A document ready to be exported: its sheets read once.
pub struct Paper<'a> {
    pub doc: &'a Doc,
    pub rules: Rules,
    pub read: Read<'a>,
    pub(crate) sheet: Vec<Item>,
    /// Rules that ask one element for what it is, under the id, the class or the tag they ask for.
    simple: HashMap<String, Vec<Simple>>,
}
struct Simple {
    asks: Asks,
    /// What it asks of the elements around, the nearest first.
    around: Vec<Asks>,
    /// How strong the selector is, then where the rule is in the sheets.
    rank: (usize, usize, usize, usize),
    body: String,
}

impl<'a> Paper<'a> {
    /// `kept` are the layers whose own `<style>` elements are written with them; those of the rest of the
    /// page are read with the document's sheets.
    pub fn new(doc: &'a Doc, read: Read<'a>, page: usize, kept: &[Root]) -> Paper<'a> {
        let mut sheets = doc.sheets().to_vec();
        for id in doc.walk(doc.pages()[page].body) {
            let n = doc.node(id);
            if n.kind() == Kind::Raw
                && let Some((_, css)) = n.text().strip_prefix("<style").and_then(|s| s.split_once('>'))
                && !kept.iter().any(|r| doc.up(id).any(|u| u == r.id))
            {
                let css = css.rsplit_once("</").map_or(css, |c| c.0);
                sheets.push(Sheet { file: doc.pages()[page].file.clone(), css: css.into() })
            }
        }
        let sheet: Vec<Item> = sheets.iter().flat_map(|s| sheet::read(&crate::links::from_folder(&s.css, &s.file))).collect();
        let mut simple: HashMap<String, Vec<Simple>> = HashMap::new();
        for (at, i) in sheet.iter().enumerate() {
            let Item::Rule { selector, body } = i else { continue };
            for s in value::list(selector) {
                let mut all = sheet::compounds(s);
                if !all.iter().all(|a| a.pseudo.is_empty() && matches!(a.after, ' ' | '>')) {
                    continue;
                }
                let count = |f: fn(&Asks) -> usize| all.iter().map(f).sum::<usize>();
                let rank = (count(|a| usize::from(!a.id.is_empty())), count(|a| a.classes.len() + a.attrs.len()), count(|a| usize::from(!a.tag.is_empty() && a.tag != "*")), at);
                let Some(asks) = all.pop() else { continue };
                all.reverse();
                let key = if !asks.id.is_empty() {
                    format!("#{}", asks.id)
                } else if let Some(c) = asks.classes.first() {
                    format!(".{c}")
                } else {
                    asks.tag.clone()
                };
                simple.entry(key).or_default().push(Simple { asks, around: all, rank, body: sheet::flat(body).into_owned() })
            }
        }
        Paper { doc, rules: Rules::read(&sheets), read, sheet, simple }
    }

    /// Whether the document has a plain rule for a class.
    pub fn knows_class(&self, c: &str) -> bool {
        self.simple.get(&format!(".{c}")).is_some_and(|r| r.iter().any(|r| r.around.is_empty() && r.asks.only_class().is_some()))
    }

    /// What the tag and the classes of a layer say, without its own style.
    pub fn classes_look(&self, id: Id, forced: &mut Vec<String>) -> Look {
        let mut out = Look::default();
        if self.simple.is_empty() {
            return out;
        }
        let keys = self.doc.attr(id, name::CLASS).split_ascii_whitespace().map(|c| format!(".{c}")).chain([self.tag(id).to_string(), format!("#{}", self.doc.attr(id, name::ID)), "*".into(), String::new()]);
        let mut all: Vec<&Simple> = keys.filter_map(|k| self.simple.get(&k)).flatten().filter(|r| self.is(id, &r.asks) && self.is_in(id, &r.asks, &r.around)).collect();
        all.sort_by_key(|r| r.rank);
        all.dedup_by_key(|r| r.rank.3);
        for r in all {
            out.say(&r.body, forced)
        }
        out
    }
    fn tag(&self, id: Id) -> &'static str {
        let n = self.doc.node(id);
        if n.kind() == Kind::Body { "body" } else { n.tag() }
    }
    /// Whether a layer is what a compound asks for.
    pub(crate) fn is(&self, id: Id, a: &Asks) -> bool {
        let n = self.doc.node(id);
        (a.tag.is_empty() || a.tag == "*" || a.tag == self.tag(id))
            && (a.id.is_empty() || a.id == self.doc.attr(id, name::ID))
            && a.classes.iter().all(|c| self.doc.attr(id, name::CLASS).split_ascii_whitespace().any(|k| k == c))
            && a.attrs.iter().all(|(k, v)| n.attrs().iter().any(|x| x.name.text() == k && v.as_ref().is_none_or(|v| **v == *x.value)))
    }
    /// Whether the elements around a layer are what a selector asks before it.
    fn is_in(&self, id: Id, asks: &Asks, around: &[Asks]) -> bool {
        let Some((next, more)) = around.split_first() else { return true };
        let mut ups = self.doc.up(id).skip(1);
        if asks.after == '>' {
            return ups.next().is_some_and(|u| self.is(u, next) && self.is_in(u, next, more));
        }
        ups.any(|u| self.is(u, next) && self.is_in(u, next, more))
    }
    /// All a layer says of its look.
    pub fn look(&self, id: Id) -> Look {
        let mut forced = vec![];
        let mut out = self.classes_look(id, &mut forced);
        out.say(self.doc.attr(id, name::STYLE), &mut forced);
        self.stand_in(id, &mut out);
        out
    }
    /// Where a live background does not run, its colours are there. Says whether the layer has one.
    pub fn stand_in(&self, id: Id, out: &mut Look) -> bool {
        let Some(s) = kalka_shade::Shade::of(self.doc, id) else { return false };
        for n in ["size", "position", "repeat", "clip", "origin", "attachment", "blend-mode"] {
            out.take(&format!("background-{n}"));
        }
        out.put("background-image", s.stand_in());
        true
    }
    /// The CSS of a layer by itself, a declaration a line, as someone pastes it in their own page.
    pub fn css(&self, root: &Root) -> String {
        let look = self.root_look(root).compact();
        // Nothing is placed from it where it goes.
        let kept = look.0.iter().filter(|(n, v)| !n.starts_with("--") && !(n == "position" && v == "relative"));
        kept.map(|(n, v)| format!("{n}: {};\n", self.worth(root.id, v))).collect()
    }
    /// The same of a layer written on its own: where it stood says nothing any more, and what it took from
    /// the layers around it is its own.
    pub fn root_look(&self, root: &Root) -> Look {
        let d = self.doc;
        let mut out = self.look(root.id);
        let loose = matches!(out.get("position"), "absolute" | "fixed" | "sticky");
        let artboard = d.is_artboard(root.id);
        let anchors = artboard || loose || out.get("position") == "relative";
        out.0.retain(|x| !is_placing(&x.0));
        if anchors {
            out.put("position", "relative")
        }
        if artboard {
            return self.with_inherited(root.id, out);
        }
        // A size that depended on the parent is the one it had there.
        let hugs = d.is_text_layer(root.id) || loose || out.get("display").starts_with("inline");
        let w = out.get("width");
        if w.contains('%') || w == "auto" || w.is_empty() && !hugs {
            out.put("width", value::to_px(root.rect[2]))
        }
        if out.get("height").contains('%') {
            out.put("height", value::to_px(root.rect[3]))
        }
        self.with_inherited(root.id, out)
    }
    pub(crate) fn with_inherited(&self, id: Id, mut out: Look) -> Look {
        for up in self.doc.up(id).skip(1) {
            for (n, v) in self.look(up).0 {
                if is_inherited(&n) && !out.has(&n) {
                    out.0.push((n, v))
                }
            }
        }
        out
    }

    /// A value with its variables replaced, those the layers around `id` set first.
    pub fn worth<'v>(&self, id: Id, v: &'v str) -> Cow<'v, str> {
        if !v.contains("var(") {
            return v.into();
        }
        let mut s = v.to_string();
        // Variables can name one another in a circle.
        for _ in 0..16 {
            let mut names = std::collections::HashSet::new();
            sheet::var_names(&s, &mut names);
            let mut changed = false;
            for n in names {
                if let Some(to) = self.set_around(id, &n) {
                    let next = put_var(&s, &n, &to);
                    changed |= next != s;
                    s = next
                }
            }
            if !changed || s.len() > 100_000 {
                break;
            }
        }
        self.doc.solve(id, &s).into_owned().into()
    }
    /// What the nearest layer that sets a variable gives it, by itself or by the mode it asks for.
    fn set_around(&self, id: Id, var: &str) -> Option<String> {
        for up in self.doc.up(id) {
            let n = self.doc.node(up);
            if n.attr(name::STYLE).is_some_and(|s| s.contains(var)) {
                let v = self.doc.style(up, var);
                if !v.is_empty() {
                    return Some(v.into());
                }
            }
            for i in &self.sheet {
                let Item::Rule { selector, body } = i else { continue };
                if !body.contains(var) || selector == ":root" {
                    continue;
                }
                let fits = value::list(selector).any(|s| match &sheet::compounds(s)[..] {
                    [one] => {
                        !(one.classes.is_empty() && one.attrs.is_empty())
                            && one.pseudo.iter().all(|p| p == ":root")
                            && one.classes.iter().all(|c| self.doc.attr(up, name::CLASS).split_ascii_whitespace().any(|k| k == c))
                            && one.attrs.iter().all(|(a, v)| n.attrs().iter().any(|x| x.name.text() == a && v.as_ref().is_none_or(|v| **v == *x.value)))
                    }
                    _ => false,
                });
                if fits && let Some(v) = decls(body).filter(|d| d.0 == var).last() {
                    return Some(v.1.into());
                }
            }
        }
        None
    }

    /// A property a layer has or takes from the nearest one around that says it, variables replaced.
    pub fn inherited(&self, id: Id, name: &str, other: &str) -> String {
        for up in self.doc.up(id) {
            let l = self.look(up);
            let v = l.get(name);
            if !v.is_empty() && v != "inherit" {
                return self.worth(up, v).into_owned();
            }
        }
        other.into()
    }

    /// Whether a layer is not exported, with all it holds.
    pub fn is_left_out(&self, id: Id) -> bool {
        let n = self.doc.node(id);
        match n.kind() {
            // Neither is what a joined shape is made of.
            Kind::Element => n.attr(name::HIDDEN).is_some() || self.doc.is_source(id),
            // What Kalka keeps for itself.
            Kind::Raw => n.text().starts_with("<template data-kalka"),
            _ => false,
        }
    }
    pub fn is_in_svg(&self, id: Id) -> bool {
        self.doc.up(id).skip(1).any(|i| self.doc.node(i).tag_name() == name::SVG)
    }
}

/// `var(--n)` and `var(--n, other)` replaced in a value.
fn put_var(v: &str, name: &str, to: &str) -> String {
    let mut out = String::new();
    let mut rest = v;
    while let Some(i) = rest.find("var(") {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let inside = &rest[4..];
        let n = inside.trim_start();
        let whole = n.strip_prefix(name).is_some_and(|r| r.trim_start().starts_with([',', ')']));
        let mut open = 1;
        let end = inside.char_indices().find_map(|(k, c)| {
            open += i32::from(c == '(') - i32::from(c == ')');
            (open == 0).then_some(k)
        });
        match end {
            Some(e) if whole => {
                out.push_str(to);
                rest = &inside[e + 1..]
            }
            _ => {
                out.push_str("var(");
                rest = inside
            }
        }
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shorthands_open_and_close() {
        let l = Look::of("padding: 1px 2px; padding-left: 3px; border: 1px solid red; gap: 4px; background: #fff; border-radius: 8px");
        assert_eq!((l.get("padding-left"), l.get("padding-right"), l.get("border-top-color"), l.get("column-gap")), ("3px", "2px", "red", "4px"));
        assert_eq!(sheet::text(&l.compact().0), "padding: 1px 2px 1px 3px; border: 1px solid red; gap: 4px; background-color: #fff; border-radius: 8px");
        assert_eq!(sheet::text(&Look::of("padding: var(--a) 2px; color: red !important; color: blue").0), "padding: var(--a) 2px; color: red");
        assert_eq!(sheet::text(&Look::of("background-size: 1px; background: url(a.png) red").0), "background: url(a.png) red");
    }
    #[test]
    fn a_variable_is_put_whole() {
        assert_eq!(put_var("a var(--x-y) var( --x , calc(1px + 2px)) b", "--x", "3"), "a var(--x-y) 3 b");
    }
}
