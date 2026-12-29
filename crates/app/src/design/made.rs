// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a page is made of, shown while nothing is picked: its colours and its fonts, each changed everywhere at once.
use super::bits::{self, Cards, U, head, msg};
use super::{Pop, fonts, lacks, shop};
use crate::design::swatch;
use crate::parts::tint::{self, Slide, Tint};
use crate::words::say;
use crate::{Kalka, shell, t};
use kalka_canvas::Canvas;
use kalka_doc::{Cursor, Doc, Id, Name, decls};
use kalka_gfx::{Path as Outline, outline_at};
use kalka_parts::variables::Variables;
use kalka_style::Rgba;
use kalka_ui::theme::*;
use kalka_ui::{Field, Float, Ink, Rect, bx, txt};
use std::collections::{BTreeMap, HashMap};
use std::hash::{DefaultHasher, Hash, Hasher};
use kalka_here::Instant;
use std::time::Duration;

#[derive(Clone, Debug)]
pub enum Msg {
    /// Opens a colour, by its place.
    Color(usize),
    Slide(Slide, (f32, f32), bool),
    Typed(String),
    Font(usize),
}

/// Colours shown at most, in rows of five.
const MOST: usize = 10;
/// A page is read as far as this: what it is made of shows long before.
const FAR: usize = 20_000;
/// How often a page that changes by itself is read again.
const REST: Duration = Duration::from_millis(500);

/// Where a colour is written.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Place {
    Style(&'static str),
    Attr(Name),
    /// One of its classes says it, for all that have it.
    Class(&'static str),
}
/// The properties a colour is read from; the last three have more than a colour.
const PROPS: [&str; 9] = ["background-color", "color", "fill", "stroke", "border-color", "text-decoration-color", "background", "border", "border-bottom"];

struct Family {
    name: String,
    weight: u16,
    /// The size of its largest text, and how many name it.
    size: f32,
    texts: usize,
}
/// The colour in hand: what it is now, and all that has it.
struct Held {
    at: usize,
    now: Rgba,
    tint: Tint,
    uses: Vec<(Id, Place, String)>,
    /// The variables that say it, and in which mode.
    vars: (Variables, Vec<(String, usize)>),
}

#[derive(Default)]
pub struct Made {
    at: Option<(u64, Id, Cursor)>,
    read: Option<Instant>,
    colors: Vec<Rgba>,
    fonts: Vec<Family>,
    held: Option<Held>,
    /// The names of families in their own font, by name and weight.
    drawn: HashMap<(String, u16), Option<(u64, Outline)>>,
}

/// The place of the colour in a value that has only one: all of it, or a part of `1px solid #ccc`.
fn color_in(v: &str) -> Option<(std::ops::Range<usize>, Rgba)> {
    if v.contains("gradient(") || v.contains("url(") {
        return None;
    }
    let mut from = 0;
    let mut deep = 0;
    for (i, c) in v.char_indices().chain([(v.len(), ' ')]) {
        match c {
            '(' => deep += 1,
            ')' => deep -= 1,
            c if c.is_whitespace() && deep == 0 => {
                if let Some(c) = Rgba::parse(&v[from..i]) {
                    return Some((from..i, c));
                }
                from = i + c.len_utf8()
            }
            _ => {}
        }
    }
    None
}

/// Every colour written on a layer, with where it is.
fn colors_of(d: &Doc, id: Id, mut f: impl FnMut(Place, &str, Rgba)) {
    let n = d.node(id);
    let style = d.attr(id, kalka_doc::name::STYLE);
    for (name, v) in decls(style) {
        if let Some(p) = PROPS.iter().find(|p| **p == name)
            && let Some((_, c)) = color_in(&d.solve(id, v))
        {
            f(Place::Style(p), v, c)
        }
    }
    let class = d.attr(id, kalka_doc::name::CLASS);
    if !class.is_empty() {
        for (name, v) in d.given(n.tag(), class) {
            if let Some(p) = PROPS.iter().find(|p| **p == name)
                && !decls(style).any(|x| x.0 == name)
                && let Some((_, c)) = color_in(&d.solve(id, v))
            {
                f(Place::Class(p), v, c)
            }
        }
    }
    for a in n.attrs() {
        if matches!(a.name.text(), "fill" | "stroke" | "stop-color")
            && let Some(c) = Rgba::parse(&a.value)
        {
            f(Place::Attr(a.name), &a.value, c)
        }
    }
}

impl Made {
    pub fn follow(&mut self, tab: u64, e: &kalka_edit::Editor, c: &Canvas, lacks: &lacks::Lacks, open: bool) -> bool {
        if !open {
            self.held = None
        }
        let d = &e.doc;
        let page = e.body();
        let now = Some((tab, page, d.cursor()));
        // The colour in hand keeps its place.
        if self.at == now || self.held.is_some() {
            return false;
        }
        let same = self.at.is_some_and(|a| (a.0, a.1) == (tab, page));
        if same && self.read.is_some_and(|r| r.elapsed() < REST) {
            return true;
        }
        if self.at.is_none_or(|a| a.0 != tab) {
            self.drawn.clear()
        }
        (self.at, self.read) = (now, Some(Instant::now()));
        let sides: HashMap<Id, f32> = c.boards().flat_map(|(b, r)| c.layers(b).iter().map(|l| (l.id, l.rect)).chain([(b, r)])).take(FAR).map(|(i, r)| (i, (r.w * r.h).sqrt())).collect();
        let mut all: HashMap<u32, (f32, Rgba)> = HashMap::new();
        for id in d.walk(page).skip(1).take(FAR) {
            colors_of(d, id, |p, _, c| {
                if c.a == 1.0 {
                    // A ground counts by its size, the rest by how often it is there.
                    let more = if matches!(p, Place::Style("background-color" | "background")) { sides.get(&id).copied().unwrap_or(0.0) / 50.0 } else { 0.0 };
                    all.entry(c.bits()).or_insert((0.0, c)).0 += 1.0 + more
                }
            })
        }
        let mut all: Vec<(f32, Rgba)> = all.into_values().collect();
        let grey = |c: Rgba| {
            let (hi, lo) = (c.r.max(c.g).max(c.b), c.r.min(c.g).min(c.b));
            hi - lo < 0.06
        };
        all.sort_by(|a, b| grey(a.1).cmp(&grey(b.1)).then(b.0.total_cmp(&a.0)).then(a.1.bits().cmp(&b.1.bits())));
        self.colors = all.into_iter().map(|c| c.1).take(MOST).collect();
        let mut fonts: BTreeMap<String, Family> = BTreeMap::new();
        for (id, name) in lacks.named().map(|(i, n)| (*i, n)).filter(|(i, _)| d.up(*i).any(|u| u == page)).take(FAR) {
            let f = fonts.entry(name.to_lowercase()).or_insert_with(|| Family { name: name.into(), weight: 400, size: 0.0, texts: 0 });
            f.texts += 1;
            let size = kalka_doc::px(&d.look(id, "font-size")).unwrap_or(16.0);
            if size > f.size {
                f.size = size;
                f.weight = match &*d.look(id, "font-weight") {
                    "bold" => 700,
                    w => w.parse().unwrap_or(400),
                }
            }
        }
        self.fonts = fonts.into_values().collect();
        self.fonts.sort_by(|a, b| b.size.total_cmp(&a.size));
        self.fonts.truncate(4);
        false
    }
}

impl super::State {
    /// The colours of the page on screen, the most seen first, for a tab they were read in.
    pub(crate) fn made_colors(&self, tab: u64) -> &[Rgba] {
        if self.made.at.is_some_and(|a| a.0 == tab) { &self.made.colors } else { &[] }
    }
}

impl Kalka {
    /// Reads the page for the panel while nothing is picked.
    pub(super) fn follow_made(&mut self) -> bool {
        let open = matches!(self.pop, Some(shell::Pop::Design(Pop::Made)));
        let tab = &self.tabs[self.tab];
        if !self.sees_variables() && (!tab.edit.picked().is_empty() || self.design.prototype) {
            return false;
        }
        let Some(c) = &tab.canvas else { return false };
        let again = self.design.made.follow(tab.care.id, &tab.edit, c, &self.design.lacks, open);
        for f in &self.design.made.fonts {
            let key = (f.name.clone(), f.weight);
            if self.design.made.drawn.contains_key(&key) {
                continue;
            }
            let own = fonts::face_of(tab, &f.name, f.weight);
            // Those of the computer come later, from a thread of their own.
            let on_disk = || self.design.fonts.of(&f.name)?.file.clone();
            let Some((bytes, at)) = own.map(|b| (b, 0)).or_else(|| on_disk().and_then(|(p, at)| Some((kalka_here::fs::read(p).ok()?, at)))) else { continue };
            let mut h = DefaultHasher::new();
            ("made", &key).hash(&mut h);
            let look = outline_at(&bytes, at, &f.name, NAME * 2.0, f.weight.into()).map(|o| (h.finish(), o));
            self.design.made.drawn.insert(key, look);
            // One a frame: a large file takes a moment.
            return true;
        }
        again
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Color(i) => {
            let Some(c) = k.design.made.colors.get(i).copied() else { return };
            let e = &k.now().edit;
            let d = &e.doc;
            let (all, mut uses, mut vars) = (Variables::of(d), vec![], vec![]);
            for id in d.walk(e.body()).skip(1) {
                colors_of(d, id, |p, v, own| {
                    if own != c {
                        return;
                    }
                    if !v.contains("var(") {
                        return uses.push((id, p, v.into()));
                    }
                    // One of a variable is changed there.
                    for (v, mode) in all.behind(d, id, v) {
                        let says = all.get(&v).and_then(|x| Rgba::parse(x.values.get(mode)?));
                        if says == Some(c) && !vars.contains(&(v.clone(), mode)) {
                            vars.push((v, mode))
                        }
                    }
                })
            }
            k.design.made.held = Some(Held { at: i, now: c, tint: Tint::default(), uses, vars: (all, vars) });
            k.pop = Some(shell::Pop::Design(Pop::Made))
        }
        Msg::Slide(what, at, last) => {
            let Some(h) = &mut k.design.made.held else { return };
            let c = h.tint.slide(h.now, what, at).opaque();
            paint(k, c, last)
        }
        Msg::Typed(s) => {
            if let Some((c, _)) = Rgba::typed(&s) {
                paint(k, c.opaque(), true)
            }
        }
        Msg::Font(i) => {
            if let Some(f) = k.design.made.fonts.get(i) {
                lacks::update(k, lacks::Msg::Ask(f.name.clone()))
            }
        }
    }
}
/// Gives the colour in hand another value, wherever it is. `last` ends the step of undo.
fn paint(k: &mut Kalka, c: Rgba, last: bool) {
    let Some(mut h) = k.design.made.held.take() else { return };
    let d = &mut k.now_mut().edit.doc;
    if !d.is_editing() {
        d.begin("Change a color")
    }
    let css = c.css();
    for (id, p, was) in &h.uses {
        let Some((at, _)) = color_in(was) else { continue };
        let v = format!("{}{css}{}", &was[..at.start], &was[at.end..]);
        match p {
            Place::Style(n) => d.set_style(*id, n, &v),
            Place::Attr(n) => d.set_attr(*id, *n, &v),
            Place::Class(n) => {
                if !kalka_style::classes::set_in_class(d, *id, n, &v) {
                    d.set_style(*id, n, &v)
                }
            }
        }
    }
    if !h.vars.1.is_empty() {
        let (all, vars) = &mut h.vars;
        for (v, mode) in vars.iter() {
            all.set(v, *mode, &css);
        }
        all.save(d, "Change a color");
    }
    if last {
        d.commit()
    }
    if let Some(x) = k.design.made.colors.get_mut(h.at) {
        *x = c
    }
    k.design.made.held = Some(Held { now: c, ..h })
}

/// The name of a family on its card.
const NAME: f32 = 22.0;

pub fn view<'a>(ui: &mut U<'a>, k: &'a Kalka, c: Cards) {
    let m = &k.design.made;
    if !m.colors.is_empty() {
        ui.col("colors", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
            head(ui, "Colors", |_| {});
            held(ui, m.held.as_ref().filter(|_| c.is_open(Pop::Made)));
            for (r, row) in m.colors.chunks(5).enumerate() {
                ui.row(("row", r), bx().fill_w().gap(6.0), |ui| {
                    for i in 0..5 {
                        match row.get(i) {
                            Some(x) => tile(ui, k, c, r * 5 + i, *x),
                            None => {
                                ui.rect(("no", i), bx().fill_w().h(TILE));
                            }
                        }
                    }
                });
            }
        });
    }
    if !m.fonts.is_empty() {
        ui.col("fonts", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
            head(ui, "Fonts", |_| {});
            for (i, f) in m.fonts.iter().enumerate() {
                card(ui, k, i, f)
            }
        });
    }
}

/// What changes the colour in hand, beside the panel.
fn held(ui: &mut U, held: Option<&Held>) {
    let Some(h) = held else { return };
    ui.popover("tint", Float::BesideLeft(18.0), bx().w(242.0).pad(12.0).gap(8.0), bits::CLOSE, |ui| {
        tint::opaque(ui, h.tint, h.now, |what, at, last| msg(super::Msg::Made(Msg::Slide(what, at, last))));
        ui.row("said", bx().fill_w().mid().gap(8.0), |ui| {
            ui.row("hex", bx().w(92.0).h(28.0).mid().pad_xy(9.0, 0.0).round(6.0).bg(FIELD), |ui| {
                ui.field("v", h.now.css().trim_start_matches('#').to_uppercase().as_str(), Field::new(txt(13.0)).select_all().at(bx().fill())).on_commit(|s| msg(super::Msg::Made(Msg::Typed(s))));
            });
            let used = match h.uses.len() {
                0 => t("Set by a variable").into(),
                1 => t("1 place").into(),
                n => say("{0} places", &[&n]),
            };
            ui.text(used, txt(12.0).color(INK_MUTED).fill());
        });
    });
}

const TILE: f32 = 44.0;

fn tile(ui: &mut U, k: &Kalka, c: Cards, i: usize, x: Rgba) {
    let held = k.design.made.held.as_ref().filter(|h| h.at == i && c.is_open(Pop::Made));
    ui.stack(("color", i), bx().fill_w().h(TILE), |ui| {
        ui.paint("square", bx().fill(), move |p, r| {
            let edge = swatch::AROUND.of(p.light);
            p.scene.rounded(r, [8.0; 4], swatch::color(x), 1.0, edge)
        });
        if held.is_some() || ui.hot() {
            let ink = if held.is_some() { ACCENT } else { INK_FAINT };
            // Inside, with the ground of the panel between: around it, the panel would cut it.
            ui.paint("ring", bx().fill(), move |p, r| {
                p.scene.rounded(r, [8.0; 4], Ink::CLEAR.of(p.light), 2.0, ink.of(p.light));
                p.scene.rounded(r.grown(-2.0), [6.0; 4], Ink::CLEAR.of(p.light), 2.0, PANEL.of(p.light))
            });
        }
    })
    .tip(name_of(x), "")
    .on_click(if held.is_some() { bits::CLOSE } else { msg(super::Msg::Made(Msg::Color(i))) });
}
/// What a colour is called: its code, as people write it.
fn name_of(c: Rgba) -> String {
    c.css().to_uppercase()
}

fn card<'a>(ui: &mut U<'a>, k: &'a Kalka, i: usize, f: &'a Family) {
    let many = k.design.made.fonts.len();
    let look = k.design.made.drawn.get(&(f.name.clone(), f.weight)).and_then(Option::as_ref);
    let here = k.pop == Some(shell::Pop::Design(Pop::Instead)) && k.design.lacks.replacing.as_ref() == Some(&f.name);
    ui.stack(("font", i), bx().fill_w(), |ui| {
        // Beside the card and not in it: a press on the list is none on the card.
        if here {
            shop::families(ui, k, Some(&f.name), Float::BesideLeft(18.0))
        }
        ui.col("card", bx().fill_w().round(10.0).bg(if here { FIELD_HOVER } else { FIELD }).hover(FIELD_HOVER).pads(14.0, 11.0, 14.0, 10.0).gap(3.0), |ui| {
            ui.stack("name", bx().fill_w().h(30.0).clip(), |ui| {
                ui.row("words", bx().fill().mid(), |ui| {
                    // Still there under the drawing: it says what it is.
                    ui.text(f.name.clone(), txt(NAME).color(if look.is_some() { Ink::CLEAR } else { INK }).fill());
                });
                if let Some((key, path)) = look {
                    ui.paint("drawn", bx().fill(), move |p, r| {
                        let color = INK.of(p.light);
                        p.text.drawing(p.scene, *key, Rect::new(r.x, r.y + r.h / 2.0 + NAME * 0.35, NAME, NAME), color, |side| path.scaled(side / (NAME * 2.0)))
                    });
                }
            });
            let role = if many == 1 { "Titles and text" } else if i == 0 { "Titles" } else { "Text" };
            ui.text(t(role), txt(12.0).color(INK_MUTED));
        })
        .on_click(if here { bits::CLOSE } else { msg(super::Msg::Made(Msg::Font(i))) });
    });
}

#[cfg(test)]
mod tests {
    use super::color_in;

    #[test]
    fn a_color_is_found_in_a_value() {
        let at = |v: &str| color_in(v).map(|c| v[c.0].to_string());
        assert_eq!(at("#ff0000").as_deref(), Some("#ff0000"));
        assert_eq!(at("1px solid rgb(1 2 3)").as_deref(), Some("rgb(1 2 3)"));
        assert_eq!(at("linear-gradient(red, blue)"), None);
        assert_eq!(at("1px solid"), None);
    }
}
