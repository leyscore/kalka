// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a layer is in HTML: its tag, and the classes it takes its look from.
use super::bits::*;
use super::write::Pen;
use super::{Msg, Pop};
use crate::commands::Command;
use crate::{Kalka, t};
use kalka_doc::{Doc, Id, name};
use kalka_edit::{Editor, Holder, holder_of};
use kalka_style::{Said, classes, letters, value};
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Item, Look, bx, txt};

/// The tags a layer can be given: those that hold words or layers and do nothing by themselves.
const TAGS: &[&str] = &[
    "div", "section", "header", "footer", "main", "nav", "article", "aside", "figure", "figcaption", "form", "fieldset", "legend", "address", "hgroup", "ul", "ol", "li", "dl", "dt", "dd", "h1", "h2",
    "h3", "h4", "h5", "h6", "p", "span", "blockquote", "pre", "a", "button", "label", "strong", "em", "small", "code", "mark", "time",
];
/// Those a browser puts in a line of words.
const INLINE: &[&str] = &["span", "a", "button", "label", "strong", "em", "small", "code", "mark", "time"];

/// What the section shows, read again after a change.
#[derive(Default)]
pub struct Markup {
    of: (u64, usize, Option<Id>),
    /// The layer whose section was asked for, though there is nothing in it.
    asked: Option<Id>,
    /// How many times it was: each brings it in sight.
    pub times: u64,
    /// What the layer says over its classes, and whether one can take it.
    own: usize,
    can_update: bool,
}
impl Markup {
    pub fn follow(&mut self, tab: usize, e: &Editor) {
        let one = if let [id] = e.picked() { Some(*id) } else { None };
        // A gesture changes the document at each frame: the count waits for its end.
        if self.of == (e.doc.rev(), tab, one) || self.of.2 == one && e.doc.is_editing() {
            return;
        }
        if self.of.1 != tab || self.of.2 != one {
            self.asked = None
        }
        self.of = (e.doc.rev(), tab, one);
        let classed = one.filter(|i| e.doc.has_attr(*i, name::CLASS));
        self.own = classed.map_or(0, |i| classes::own_look(&e.doc, i).len());
        self.can_update = self.own > 0 && classed.is_some_and(|i| classes::class_to_update(&e.doc, i).is_some())
    }
}

/// The tag a layer has when nobody chose one.
fn usual(d: &Doc, id: Id) -> &'static str {
    if d.is_text_layer(id) {
        "span"
    } else if holder_of(d, id) == Some(Holder::Section) {
        "section"
    } else {
        "div"
    }
}
/// Drawings, pictures and fields stay what they are, and what an instance holds is its component's to say.
fn takes_tag(d: &Doc, id: Id) -> bool {
    TAGS.contains(&d.node(id).tag()) && !d.up(id).any(|i| d.node(i).tag_name() == name::SVG) && kalka_parts::source_of(d, id).is_none()
}
fn shows(k: &Kalka, id: Id) -> bool {
    let d = &k.now().edit.doc;
    k.design.markup.asked == Some(id) || d.has_attr(id, name::CLASS) || takes_tag(d, id) && !is_usual(d, id)
}
/// Texts are `<p>` or `<span>`, as they were drawn or brought in.
fn is_usual(d: &Doc, id: Id) -> bool {
    let tag = d.node(id).tag();
    tag == usual(d, id) || tag == "p" && d.is_text_layer(id)
}

/// Makes the picked layer another element. It stays the same kind of layer, and looks the same.
fn set_tag(p: &mut Pen, to: &str) {
    let [id] = *p.e.picked() else { return };
    if !takes_tag(&p.e.doc, id) || p.e.doc.node(id).tag() == to {
        return;
    }
    let (kind, is_text) = (holder_of(&p.e.doc, id), p.e.doc.is_text_layer(id));
    let before = letters::letters(Said { doc: &p.e.doc, rules: p.rules }, id);
    let d = &mut p.e.doc;
    d.set_tag(id, to);
    // The kind is written down only where the tag alone would say another.
    if matches!(d.attr(id, name::KALKA_TYPE), "frame" | "section") {
        d.remove_attr(id, name::KALKA_TYPE)
    }
    if holder_of(d, id) != kind || d.is_text_layer(id) != is_text {
        match kind {
            Some(Holder::Section) => d.set_attr(id, name::KALKA_TYPE, "section"),
            Some(Holder::Frame) => d.set_attr(id, name::KALKA_TYPE, "frame"),
            _ => {}
        }
    }
    let after = letters::letters(Said { doc: d, rules: p.rules }, id);
    let mut keep: Vec<(&str, String)> = vec![];
    if after.size != before.size {
        keep.push(("font-size", format!("{}px", value::show(before.size, 2))))
    }
    if after.weight != before.weight {
        keep.push(("font-weight", value::show(before.weight, 0)))
    }
    if after.italic != before.italic {
        keep.push(("font-style", if before.italic { "italic" } else { "normal" }.into()))
    }
    // Browsers have a face of their own for code, and colours for what is marked.
    if matches!(to, "pre" | "code") && d.style(id, "font-family").is_empty() {
        keep.push(("font-family", letters::family_css(&before.family)))
    }
    if to == "mark" {
        let look = |n: &str| d.look(id, n).is_empty();
        if look("background") && look("background-color") {
            keep.push(("background-color", "transparent".into()))
        }
        if look("color") {
            keep.push(("color", "inherit".into()))
        }
    }
    if !is_text && INLINE.contains(&to) && d.look(id, "display").is_empty() {
        keep.push(("display", "block".into()))
    }
    d.set_styles(id, &keep)
}

pub fn choose_tag(k: &mut Kalka, to: &'static str) {
    k.pop = None;
    keep_in_sight(k);
    k.redesign("HTML tag", false, |p| set_tag(p, to))
}
/// `id` is the layer they were typed for: the keyboard may leave the field because another was picked.
pub fn type_classes(k: &mut Kalka, id: Id, words: &str) {
    let d = &mut k.now_mut().edit.doc;
    if d.has(id) && classes::names(d.attr(id, name::CLASS)) != classes::names(words) {
        d.begin("Classes");
        classes::set_classes(d, id, words);
        d.commit();
        keep_in_sight(k)
    }
}
pub fn ask(k: &mut Kalka) {
    k.pop = None;
    k.design.markup.times += 1;
    keep_in_sight(k)
}
/// The section stays when what it shows goes back to nothing.
fn keep_in_sight(k: &mut Kalka) {
    k.follow_design();
    k.design.markup.asked = k.now().edit.picked().first().copied()
}
pub fn with_class(k: &mut Kalka, label: &str, f: fn(&mut Doc, Id)) {
    k.redesign(label, false, |p| {
        if let [id] = *p.e.picked() {
            f(&mut p.e.doc, id)
        }
    })
}

/// The menu at the end of the layer's name: the sections it can have, and what is seldom done.
pub fn more(ui: &mut U, c: Cards) {
    ui.stack("more", bx().size(19.0, 28.0), |ui| {
        ui.row("in", bx().size(24.0, 28.0).mid().float(Float::At(0.0, 0.0)), |ui| {
            small(ui, Icon::More, "More", c.is_open(Pop::More), open(c, Pop::More));
        });
        if c.is_open(Pop::More) {
            let e = &c.k.now().edit;
            let mut items = vec![];
            if let [id] = *e.picked() && !shows(c.k, id) {
                items.extend([Item::new("HTML", msg(Msg::AskMarkup)), Item::LINE])
            }
            if super::states::has_none(c.k) {
                items.extend([Item::sub(t("Add a state"), super::states::menu(c.k)), Item::LINE])
            }
            let masks = e.picked().iter().all(|i| kalka_edit::is_mask(&e.doc, *i));
            items.push(Item::new(t(if masks { "Remove mask" } else { "Use as mask" }), crate::Msg::Do(Command::Mask)).off(!crate::commands::can(c.k, Command::Mask)));
            ui.menu("menu", Float::UnderRight(4.0), 180.0, items, CLOSE)
        }
    });
}

/// `lined`: names of empty sections come before; it says so for what follows.
pub fn section(ui: &mut U, c: Cards, lined: bool) -> bool {
    let e = &c.k.now().edit;
    let [id] = *e.picked() else { return lined };
    if !shows(c.k, id) {
        return lined;
    }
    let d = &e.doc;
    if !lined {
        super::hair(ui, "HTML")
    }
    ui.col("html", bx().fill_w().gap(6.0).pads(0.0, 4.0, 0.0, 4.0).settles(), |ui| {
        if takes_tag(d, id) {
            let (now, usual) = (d.node(id).tag(), usual(d, id));
            let auto = format!("{} ({usual})", t("Auto"));
            beside(ui, "Tag", |ui| {
                choice(ui, c, if now == usual { &auto } else { now }, Pop::Tag, || {
                    let first = Item::new(auto.clone(), msg(Msg::Tag(usual))).on(now == usual);
                    std::iter::once(first).chain(TAGS.iter().filter(|t| **t != usual).map(|t| Item::new(*t, msg(Msg::Tag(t))).on(now == *t))).collect()
                })
            })
        }
        beside(ui, "Classes", |ui| {
            ui.value(("classes", id), d.attr(id, name::CLASS), Look { prose: true, hint: "hero card", ..Look::default() }, move |e| msg(Msg::Classes(id, e)));
        });
        let m = &c.k.design.markup;
        if m.own > 0 {
            let words = if m.own == 1 { t("1 value of its own").to_string() } else { t("{n} values of its own").replace("{n}", &m.own.to_string()) };
            ui.text(words, txt(12.0).line(18.0).color(INK_MUTED));
            line(ui, "do", |ui| {
                half(ui, "Reset to class", msg(Msg::ResetLook));
                if m.can_update {
                    half(ui, "Update class", msg(Msg::UpdateClass))
                }
            })
        }
    });
    true
}
fn half(ui: &mut U, words: &'static str, m: crate::Msg) {
    ui.row(words, bx().fill_w().h(28.0).center().round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        ui.text(t(words), txt(12.0).medium().color(INK_LABEL));
    })
    .on_click(m);
}
