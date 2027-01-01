// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Local styles: a colour, a text, an effect or a grid that layers use by name. Each is a hidden layer
//! of the document's internal page, drawn as the style says; a layer that uses it names it among its
//! props and has a copy of its values, so that nothing else needs to know of styles.
//!
//! With [`crate::watch`], giving a layer the name is enough, by [`use_style`] or any other way: it gets the
//! values. An edit of the style reaches every layer that uses it, and one that a layer gets by hand ends
//! its use.
use crate::instance::name_layer;
use crate::tree::{link, linked};
use crate::{instance_of, overrides, step};
use kalka_doc::{Change, Cursor, Did, Doc, Id, NONE, Name, Page, name};
use kalka_style::props::{self, Members, text_of};
use kalka_style::stroke::{set_strokes, strokes};
use kalka_style::{Rules, Said, effect, paint, value};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::hash::{BuildHasher, Hasher};
use std::sync::Arc;

const STYLE_ID: &str = "data-kalka-style-id";
const INTERNAL: &str = "data-kalka-internal";
const KIND: &str = "sharedStyleType";
/// Where a person says what a style is for, as for a component.
const ABOUT: &str = "symbolDescription";
/// The page of what a library gave: its styles are not the document's.
pub(crate) const LIBRARY_PAGE: &str = "Kalka library definitions";

/// The ways to use a style. A colour paints strokes as well as fills.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum StyleUse {
    Fill,
    Stroke,
    Text,
    Effect,
    Grid,
}
use StyleUse::*;

const WORDS: &[&str] = &["font-family", "font-size", "font-weight", "font-style", "font-variation-settings", "font-feature-settings", "line-height", "letter-spacing", "text-decoration", "text-decoration-line", "text-transform", "text-indent"];
const WORD_PROPS: &[&str] =
    &["fontFamily", "fontSize", "fontWeight", "italic", "lineHeight", "lineHeightUnit", "letterSpacing", "letterSpacingUnit", "paragraphSpacing", "paragraphIndent", "listSpacing", "textDecoration", "textCase", "fontFeatures"];
const PAINTS: &[&str] = &["background", "background-color", "background-image", "background-size", "background-position", "background-repeat", "background-blend-mode", "background-clip", "-webkit-background-clip", "color", "object-fit"];
const LIGHTS: &[&str] = &["box-shadow", "text-shadow", "filter", "backdrop-filter", "-webkit-backdrop-filter"];

impl StyleUse {
    pub const ALL: [StyleUse; 5] = [Fill, Stroke, Text, Effect, Grid];

    /// The member that names the style.
    fn link(self) -> &'static str {
        ["fillStyleId", "strokeStyleId", "textStyleId", "effectStyleId", "gridStyleId"][self as usize]
    }
    /// What a style used so is.
    pub fn kind(self) -> &'static str {
        ["FILL", "FILL", "TEXT", "EFFECT", "GRID"][self as usize]
    }
    /// The CSS and the members that hold its values.
    fn css(self) -> &'static [&'static str] {
        match self {
            Fill => PAINTS,
            Text => WORDS,
            Effect => LIGHTS,
            Stroke | Grid => &[],
        }
    }
    fn members(self) -> &'static [&'static str] {
        match self {
            Fill => &["fills"],
            Stroke => &["strokes"],
            Text => WORD_PROPS,
            Effect => &["effects"],
            Grid => &["layoutGrids"],
        }
    }
    /// All that a layer says of this, to tell whether an edit changed it.
    fn said(self, style: &str, p: &Members) -> Vec<String> {
        let mut out: Vec<String> = vec![];
        if self == Stroke {
            // Its paints alone: the width, the side and the ends are the layer's.
            for v in p.get("strokes").and_then(Value::as_array).into_iter().flatten() {
                let mut m = v.as_object().cloned().unwrap_or_default();
                m.retain(|k, _| !matches!(k.as_str(), "weight" | "align" | "cap" | "join" | "dashPattern"));
                out.push(Value::from(m).to_string())
            }
            for (n, v) in kalka_doc::decls(style).filter(|d| (d.0.starts_with("border") || d.0.starts_with("outline")) && !d.0.contains("radius") && d.0 != "outline-offset") {
                let ink = |w: &&str| value::px(w).is_none() && !matches!(*w, "solid" | "dashed" | "dotted" | "double" | "none" | "thin" | "medium" | "thick");
                let ink: Vec<&str> = value::words(v).filter(ink).collect();
                if !ink.is_empty() && !n.ends_with("-style") && !out.contains(&ink.join(" ")) {
                    out.push(ink.join(" "))
                }
            }
            return out;
        }
        out.extend(kalka_doc::decls(style).filter(|d| self.css().contains(&d.0)).map(|(n, v)| format!("{n}:{v}")));
        out.extend(self.members().iter().filter_map(|k| Some(format!("{k}:{}", p.get(*k)?))));
        out.sort();
        out
    }
}

/// `FILL`, `TEXT`, `EFFECT` or `GRID` for a style, nothing for any other layer.
pub fn style_kind(d: &Doc, id: Id) -> Option<&'static str> {
    if !d.has_attr(id, Name::of(STYLE_ID)) {
        return None;
    }
    let k = props::member(d, id, KIND)?;
    ["FILL", "TEXT", "EFFECT", "GRID"].into_iter().find(|x| k == *x)
}
fn kept(d: &Doc) -> impl Iterator<Item = (bool, Id)> + '_ {
    let named = Name::of(STYLE_ID);
    d.pages().iter().flat_map(|p| d.layers(p.body).map(|i| (p.internal && p.name == LIBRARY_PAGE, i))).filter(move |(_, i)| d.has_attr(*i, named))
}
/// The document's own styles used this way, in their order.
pub fn styles(d: &Doc, u: StyleUse) -> Vec<Id> {
    kept(d).filter(|(borrowed, i)| !borrowed && style_kind(d, *i) == Some(u.kind())).map(|k| k.1).collect()
}
/// What layers name a style by.
pub fn style_id(d: &Doc, style: Id) -> &str {
    d.attr(style, Name::of(STYLE_ID))
}
/// The style of this id, a library's too.
pub fn style_named(d: &Doc, id: &str) -> Option<Id> {
    kept(d).map(|k| k.1).find(|i| !id.is_empty() && style_id(d, *i) == id)
}
/// The id of the style a layer uses this way. It may be gone from the document.
pub fn style_used(d: &Doc, id: Id, u: StyleUse) -> Option<String> {
    match props::member(d, id, u.link())? {
        Value::String(s) if !s.is_empty() => Some(s),
        _ => None,
    }
}
/// Text styles are for text, and grids for what holds other layers.
pub fn takes_style(d: &Doc, id: Id, u: StyleUse) -> bool {
    match u {
        Text => d.is_text_layer(id),
        Grid => kalka_style::flow::is_frame(d, id),
        Fill | Stroke | Effect => d.is_layer(id),
    }
}

/// The layers that use a style in some way, but for the copies that take it from what they copy.
pub fn style_users(d: &Doc, id: &str) -> Vec<(Id, StyleUse)> {
    let mut out = vec![];
    for i in d.pages().iter().flat_map(|p| d.walk(p.body)) {
        let p = d.attr(i, name::KALKA_PROPS);
        if id.is_empty() || !p.contains("StyleId\"") || !p.contains(id) || d.has_attr(i, Name::of(STYLE_ID)) {
            continue;
        }
        out.extend(StyleUse::ALL.into_iter().filter(|u| style_used(d, i, *u).as_deref() == Some(id) && !is_taken(d, i, *u)).map(|u| (i, u)))
    }
    out
}
/// Whether a copy has its style from what it copies.
fn is_taken(d: &Doc, id: Id, u: StyleUse) -> bool {
    if link(d, id).is_none() || instance_of(d, id).is_none() {
        return false;
    }
    linked(d, id).is_some_and(|s| style_used(d, s, u) == style_used(d, id, u)) && !is_own(d, id, u)
}
/// Whether an instance, any of those around, was given it for this copy.
fn is_own(d: &Doc, id: Id, u: StyleUse) -> bool {
    d.up(id).filter(|i| crate::is_instance(d, *i)).any(|i| overrides(d, i).iter().any(|o| o.field == u.link() && crate::source_of(d, id).is_some_and(|s| d.attr(s, name::KALKA_ID) == o.node)))
}

/// Has a layer use a style, or none. In an instance that is the instance's own.
pub fn use_style(d: &mut Doc, id: Id, u: StyleUse, style: Option<Id>) {
    let to = style.map(|s| style_id(d, s).to_string());
    if style_used(d, id, u) == to || style.is_some_and(|s| style_kind(d, s) != Some(u.kind())) {
        return;
    }
    let label = if to.is_some() { "Apply style" } else { "Detach style" };
    step(d, label, |d| {
        // Layers are followed by their ids.
        name_layer(d, id);
        props::set(d, id, [(u.link(), to.map(Value::from))])
    })
}

/// Makes a style, last of its kind, with what a layer has when one is given; that layer uses it then.
pub fn add_style(d: &mut Doc, u: StyleUse, name_of: &str, from: Option<Id>) -> Id {
    step(d, "Create style", |d| {
        let body = page_of_styles(d);
        let id = d.create(if u == Text { "span" } else { "div" });
        if matches!(u, Fill | Stroke | Effect) {
            d.set_attr(id, name::KALKA_TYPE, "rectangle")
        }
        d.set_attr(id, name::KALKA_NAME, name_of.trim());
        d.set_attr(id, Name::of(INTERNAL), "");
        d.set_attr(id, Name::of(STYLE_ID), &unique());
        d.set_attr(id, name::STYLE, "width: 100px; height: 100px");
        props::set(d, id, [(KIND, Some(u.kind().into()))]);
        if u == Text {
            let t = d.create_text("Ag");
            d.insert(t, id, NONE)
        }
        if let Some(from) = from {
            take(d, from, id, u, true)
        }
        d.insert(id, body, NONE);
        if let Some(from) = from {
            name_layer(d, from);
            let s = style_id(d, id).to_string();
            props::set(d, from, [(u.link(), Some(s.into()))])
        }
        id
    })
}
/// Has a style say what a layer looks like; the layers that use it follow, and this one uses it.
pub fn update_style(d: &mut Doc, style: Id, u: StyleUse, from: Id) {
    if style_kind(d, style) == Some(u.kind()) {
        step(d, "Update style", |d| {
            take(d, from, style, u, true);
            let s = style_id(d, style).to_string();
            props::set(d, from, [(u.link(), Some(s.into()))])
        })
    }
}

/// The page of the styles, made when there is none: on a page of the person's they would go with it.
pub(crate) fn page_of_styles(d: &mut Doc) -> Id {
    if let Some(p) = d.pages().iter().find(|p| p.internal && p.name != LIBRARY_PAGE) {
        return p.body;
    }
    hidden_page(d, "Internal Only Canvas", "pages/internal-only-canvas.html")
}
pub(crate) fn hidden_page(d: &mut Doc, called: &str, file: &str) -> Id {
    let body = d.create("body");
    let mut all = d.pages().to_vec();
    let mut file = file.to_string();
    while all.iter().any(|p| p.file == file) {
        file = file.replace(".html", "-2.html")
    }
    all.push(Page { id: d.fresh_id(), name: called.into(), file, body, head: String::new(), internal: true });
    d.set_pages("Add page", all);
    body
}

/// An id nothing else has, in the shape the official app gives.
pub(crate) fn unique() -> String {
    let mut n = [0u64; 2].map(|_| std::hash::RandomState::new().build_hasher().finish());
    n[0] = n[0] & !0xf000 | 0x4000;
    n[1] = n[1] & !(0b11 << 62) | 0b10 << 62;
    format!("{:08x}-{:04x}-{:04x}-{:04x}-{:012x}", n[0] >> 32, n[0] >> 16 & 0xffff, n[0] & 0xffff, n[1] >> 48, n[1] & 0xffff_ffff_ffff)
}

pub fn rename_style(d: &mut Doc, style: Id, to: &str) {
    let to = to.trim();
    if !to.is_empty() && d.attr(style, name::KALKA_NAME) != to {
        step(d, "Rename style", |d| d.set_attr(style, name::KALKA_NAME, to))
    }
}
pub fn about_style(d: &Doc, style: Id) -> String {
    text_of(&props::read(d, style), ABOUT).into()
}
pub fn describe_style(d: &mut Doc, style: Id, text: &str) {
    if about_style(d, style) != text.trim() {
        let to = Some(text.trim()).filter(|t| !t.is_empty()).map(Value::from);
        step(d, "Edit style description", |d| props::set(d, style, [(ABOUT, to)]))
    }
}
/// A copy of a style right after it. Layers stay on the first.
pub fn duplicate_style(d: &mut Doc, style: Id) -> Id {
    step(d, "Duplicate style", |d| {
        let new = d.copy(style);
        d.set_attr(new, Name::of(STYLE_ID), &unique());
        let was = d.attr(style, name::KALKA_NAME).to_string();
        let taken: Vec<String> = kept(d).map(|k| d.attr(k.1, name::KALKA_NAME).to_string()).collect();
        // `Main 2`, then `Main 3`.
        let stem = was.rsplit_once(' ').filter(|(_, n)| n.parse::<u32>().is_ok()).map_or(was.as_str(), |s| s.0);
        let free = (2..).map(|n| format!("{stem} {n}")).find(|n| !taken.contains(n)).expect("numbers do not end");
        d.set_attr(new, name::KALKA_NAME, &free);
        let (parent, next) = (d.parent(style).unwrap_or(NONE), d.next(style).unwrap_or(NONE));
        if parent != NONE {
            d.insert(new, parent, next)
        }
        new
    })
}
/// Puts a style just before another in their list, or last.
pub fn move_style(d: &mut Doc, style: Id, before: Option<Id>) {
    if before == Some(style) {
        return;
    }
    step(d, "Move style", |d| {
        let page = before.and_then(|b| d.parent(b)).unwrap_or_else(|| page_of_styles(d));
        d.move_to(style, page, before.unwrap_or(NONE));
    })
}
/// Deletes a style. The layers that used it keep their look and are free of it.
pub fn remove_style(d: &mut Doc, style: Id) {
    let id = style_id(d, style).to_string();
    step(d, "Delete style", |d| {
        for (n, u) in style_users(d, &id) {
            props::set(d, n, [(u.link(), None)])
        }
        d.remove(style)
    })
}

// ---- the values

/// Gives `to` what `from` says of a use of styles. `whole` for a style: a stroke's paints are a style's
/// fills.
fn take(d: &mut Doc, from: Id, to: Id, u: StyleUse, whole: bool) {
    let rules = Rules::default();
    let size = |d: &Doc| ["width", "height"].map(|n| value::px(&d.look(to, n)).unwrap_or(100.0)).into();
    let is_box = |d: &Doc, id: Id| !d.is_text_layer(id) && !paint::is_drawing(d, id) && d.node(id).tag_name() != name::IMG;
    let same = is_box(d, from) == is_box(d, to) && is_box(d, to) || u == Text;
    match u {
        Fill | Effect | Text if same => {
            // As written, with what the app made for it, such as the picture of an adjusted one.
            let mut css: Vec<(&str, String)> = u.css().iter().map(|n| (*n, d.last_look(from, &[n]).map_or(String::new(), |v| v.1.to_string()))).collect();
            if u == Fill {
                // A box has a colour for the words it holds.
                css.retain(|c| c.0 != "color")
            }
            props::restyle(d, to, &css);
            let p = props::read(d, from);
            let all = u.members().iter().map(|k| (*k, p.get(*k).cloned()));
            props::set(d, to, all)
        }
        Fill => {
            let list = paint::fills(Said { doc: d, rules: &rules }, from);
            paint::set_fills(d, &rules, to, &list, size(d), &mut |f| f.image.clone())
        }
        Effect => {
            let list = effect::effects(Said { doc: d, rules: &rules }, from);
            effect::set_effects(d, &rules, to, &list, size(d))
        }
        Stroke if whole => {
            let list: Vec<_> = strokes(Said { doc: d, rules: &rules }, from).list.into_iter().map(|s| s.paint).collect();
            paint::set_fills(d, &rules, to, &list, size(d), &mut |f| f.image.clone())
        }
        Stroke => {
            let paints = paint::fills(Said { doc: d, rules: &rules }, from);
            let mut now = strokes(Said { doc: d, rules: &rules }, to);
            let (old, first) = (std::mem::take(&mut now.list), kalka_style::stroke::first_line(d, to));
            let like = |i: usize| old.get(i).or(old.last()).cloned().unwrap_or_else(|| first.clone());
            now.list = paints.into_iter().enumerate().map(|(i, paint)| kalka_style::Stroke { paint, ..like(i) }).collect();
            set_strokes(d, &rules, to, &now)
        }
        Text => {}
        Grid => {
            let g = props::member(d, from, "layoutGrids");
            props::set(d, to, [("layoutGrids", g)])
        }
    }
}

// ---- following the edits

/// Keeps layers and styles together. Runs before instances follow, then marks what they were given.
#[derive(Default)]
pub(crate) struct Follow {
    at: Cursor,
    step: u64,
    /// Attributes as they were left, for the steps that are followed at each move.
    left: HashMap<(Id, Name), Option<Arc<str>>>,
}

fn is_ours(n: Name) -> bool {
    matches!(n, name::STYLE | name::KALKA_PROPS) || n == Name::of("fill") || n == Name::of("stroke")
}

impl Follow {
    pub fn run(&mut self, d: &mut Doc) {
        let (now, began) = d.step();
        if now != self.step {
            self.step = now;
            self.left.clear()
        }
        let changes = d.changes_since(self.at.max(began));
        let (mut touched, mut gone) = (HashSet::new(), false);
        for c in changes {
            match *c {
                Change::Attr(i, n) if is_ours(n) => drop(touched.insert(i)),
                Change::Removed { node, .. } => gone |= d.has_attr(node, Name::of(STYLE_ID)),
                Change::All => {
                    touched.clear();
                    touched.extend(d.did(|_| true).into_iter().filter_map(|x| match x {
                        Did::Attr { node, name, .. } if is_ours(name) => Some(node),
                        Did::Removed { node, .. } => {
                            gone |= d.has_attr(node, Name::of(STYLE_ID));
                            None
                        }
                        _ => None,
                    }));
                    break;
                }
                _ => {}
            }
        }
        // Most edits have nothing to do with styles.
        touched.retain(|i| holds(d, *i).is_some());
        if !touched.is_empty() {
            self.edited(d, &touched)
        }
        if gone {
            self.freed(d)
        }
    }
    /// What was written since `run` is no edit of the person's.
    pub fn done(&mut self, d: &Doc) {
        let (_, began) = d.step();
        for c in d.changes_since(self.at.max(began)) {
            if let Change::Attr(i, n) = *c
                && is_ours(n)
                && holds(d, i).is_some()
            {
                self.left.insert((i, n), value_of(d, i, n));
            }
        }
        self.at = d.cursor()
    }

    fn edited(&mut self, d: &mut Doc, touched: &HashSet<Id>) {
        let mut was: HashMap<Id, HashMap<Name, Option<Arc<str>>>> = HashMap::new();
        for x in d.did(|i| touched.contains(&i)) {
            if let Did::Attr { node, name, old, .. } = x
                && is_ours(name)
            {
                was.entry(node).or_default().entry(name).or_insert_with(|| self.left.get(&(node, name)).cloned().unwrap_or(old));
            }
        }
        let mut order: Vec<Id> = was.keys().copied().collect();
        order.sort_unstable();
        let mut styles = vec![];
        for id in order {
            if d.page_of(id).is_none() && d.has_attr(id, Name::of(STYLE_ID)) {
                continue;
            }
            if d.has_attr(id, Name::of(STYLE_ID)) {
                styles.push(id);
                continue;
            }
            let Some(layer) = holds(d, id) else { continue };
            let old = |n: Name| was[&id].get(&n).map_or_else(|| d.attr(id, n).to_string(), |v| v.as_deref().unwrap_or("").to_string());
            let old_style = old(name::STYLE);
            if layer != id {
                // A shape of a drawing: its ink is the drawing's.
                let changed = |n: &str| old(Name::of(n)) != d.attr(id, Name::of(n)) || paint_of(&old_style, n) != paint_of(d.attr(id, name::STYLE), n);
                for (u, _) in [(Fill, changed("fill")), (Stroke, changed("stroke"))].into_iter().filter(|x| x.1) {
                    free(d, layer, u)
                }
                continue;
            }
            let before: Members = serde_json::from_str(&old(name::KALKA_PROPS)).unwrap_or_default();
            for u in StyleUse::ALL {
                let p = props::read(d, id);
                let Some(style) = p.get(u.link()).and_then(Value::as_str).filter(|s| !s.is_empty()) else { continue };
                if text_of(&before, u.link()) != style {
                    if let Some(s) = style_named(d, style) {
                        take(d, s, id, u, false)
                    }
                } else if u.said(&old_style, &before) != u.said(d.attr(id, name::STYLE), &p) {
                    free(d, id, u)
                }
            }
        }
        for s in styles {
            let id = style_id(d, s).to_string();
            // A copy of a style that is still looking for its own id is not the style.
            if style_named(d, &id) == Some(s) {
                for (n, u) in style_users(d, &id) {
                    take(d, s, n, u, false)
                }
            }
        }
    }
    /// Styles were taken away: nobody uses one that is nowhere.
    fn freed(&mut self, d: &mut Doc) {
        let gone: HashSet<String> = d.did(|i| d.has_attr(i, Name::of(STYLE_ID))).iter().filter_map(|x| if let Did::Removed { node, .. } = x { Some(style_id(d, *node).to_string()) } else { None }).collect();
        for id in gone {
            if style_named(d, &id).is_none() {
                for (n, u) in style_users(d, &id) {
                    free(d, n, u)
                }
            }
        }
    }
}
fn free(d: &mut Doc, id: Id, u: StyleUse) {
    if style_used(d, id, u).is_some() {
        props::set(d, id, [(u.link(), None)])
    }
}
fn paint_of(style: &str, n: &str) -> String {
    kalka_doc::decls(style).filter(|d| d.0 == n).last().map_or(String::new(), |d| d.1.into())
}
fn value_of(d: &Doc, id: Id, n: Name) -> Option<Arc<str>> {
    d.node(id).attrs().iter().find(|a| a.name == n).map(|a| a.value.clone())
}
/// The layer that an edit of this node concerns, when it is a style or uses one.
fn holds(d: &Doc, id: Id) -> Option<Id> {
    let layer = d.up(id).find(|i| d.has_attr(*i, name::KALKA_ID))?;
    (d.has_attr(layer, Name::of(STYLE_ID)) || d.attr(layer, name::KALKA_PROPS).contains("StyleId\"")).then_some(layer)
}
