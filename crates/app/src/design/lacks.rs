// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the canvas says of the fonts a page names and the document does not bring: those of the free
//! catalogue are added in one press, the others are replaced by hand.
use crate::bell::{self, Tone};
use super::bits::{U, msg};
use super::catalogue::{Free, State};
use super::fonts::{Fonts, brought};
use super::{Pop, shop};
use crate::words::say;
use crate::{Kalka, shell, t};
use kalka_canvas::Wake;
use kalka_doc::{Change, Cursor, Doc, Id, name};
use kalka_edit::Editor;
use kalka_style::letters::{family_css, unquoted};
use kalka_style::{Said, value};
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Rect, bx, txt};
use std::collections::{BTreeMap, HashMap, HashSet};

/// In place of a family that is nowhere: all of them.
const EVERY: &str = "";

#[derive(Clone, Debug)]
pub enum Msg {
    /// Adds every one the catalogue has, or this one.
    Add(Option<String>),
    Unfold,
    PutAway,
    /// Picks the layers whose font is nowhere.
    Select,
    /// Opens the list of fonts, for one to stand in for this one, or for `EVERY` one.
    Ask(String),
    Replace(String, String),
}

/// What the lists were worked out from: how many fonts the catalogue and the computer have.
type Known = (State, bool, usize, usize);

#[derive(Default)]
pub struct Lacks {
    at: Option<(u64, Id, Cursor)>,
    /// The family each element of the page names, for those that name one.
    of: HashMap<Id, String>,
    known: Option<Known>,
    /// Families the catalogue can give.
    pub free: Vec<String>,
    /// Families nothing here has, and how many elements name them.
    pub gone: Vec<(String, usize)>,
    /// The families of a card that was put away: it comes back for others only.
    seen: HashSet<String>,
    open: bool,
    /// How many of the fonts asked for here have come; `None` when none was.
    came: Option<usize>,
    /// The family the open list replaces.
    pub replacing: Option<String>,
}

/// The first family of a list; none for those that any computer has something for.
fn family_of(d: &Doc, id: Id) -> Option<String> {
    const ANY: [&str; 13] = ["inter", "inherit", "initial", "unset", "revert", "system-ui", "sans-serif", "serif", "monospace", "cursive", "fantasy", "emoji", "math"];
    let css = Said::of(d).get(id, "font-family");
    let f = unquoted(value::list(&css).next()?);
    let low = f.to_ascii_lowercase();
    let any = low.is_empty() || low.contains('(') || low.starts_with("ui-") || low.starts_with("-apple") || low == "blinkmacsystemfont" || ANY.contains(&&*low);
    (!any).then_some(f)
}

impl Lacks {
    /// Catches up with the page: `true` when what it names may be another.
    fn follow(&mut self, tab: u64, e: &Editor) -> bool {
        let (d, page) = (&e.doc, e.body());
        let now = Some((tab, page, d.cursor()));
        if self.at == now {
            return false;
        }
        if self.at.is_none_or(|a| a.0 != tab) {
            *self = Lacks::default()
        }
        let changes = self.at.filter(|a| a.1 == page).map_or(&[Change::All][..], |a| d.changes_since(a.2));
        self.at = now;
        if changes.iter().any(|c| matches!(c, Change::All | Change::Pages | Change::TextFile)) {
            self.of = d.walk(page).filter_map(|i| Some((i, family_of(d, i)?))).collect();
            return true;
        }
        let mut other = false;
        for c in changes {
            let (top, all) = match *c {
                Change::Attr(id, name::STYLE | name::CLASS) => (id, false),
                Change::Inserted { node, .. } | Change::Removed { node, .. } => (node, true),
                _ => continue,
            };
            let here = d.up(top).last() == Some(page);
            for id in d.walk(top).take(if all { usize::MAX } else { 1 }) {
                let f = here.then(|| family_of(d, id)).flatten();
                if self.of.get(&id) != f.as_ref() {
                    other = true;
                    match f {
                        Some(f) => self.of.insert(id, f),
                        None => self.of.remove(&id),
                    };
                }
            }
        }
        other
    }
    /// Sorts the families named: in the document, free, on this computer or nowhere.
    pub fn tend(&mut self, tab: u64, e: &Editor, fonts: &mut Fonts, online: bool, wake: &Wake) {
        let other = self.follow(tab, e);
        if self.of.is_empty() {
            self.free.clear();
            self.gone.clear();
            return;
        }
        let known = |f: &Fonts| Some((f.web.state, online, f.web.list.len(), f.all.len()));
        if !other && self.known == known(fonts) {
            // The computer's fonts come from a thread of their own.
            return if fonts.all.is_empty() { fonts.start(wake) };
        }
        let own: Vec<String> = brought(e.doc.sheets()).iter().map(|f| f.to_lowercase()).collect();
        let mut count: BTreeMap<String, (&str, usize)> = BTreeMap::new();
        for f in self.of.values() {
            count.entry(f.to_lowercase()).or_insert((f, 0)).1 += 1
        }
        count.retain(|low, _| !own.contains(low));
        if !count.is_empty() {
            fonts.start(wake);
            if online && fonts.web.state == State::Unasked {
                fonts.web.open(wake);
                fonts.web.ask_list()
            }
        }
        (self.free, self.gone) = Default::default();
        for (low, (f, n)) in count {
            if online && fonts.web.named(&low).is_some() {
                self.free.push(f.into())
            } else if !fonts.all.is_empty() && fonts.of(&low).is_none() && !(online && fonts.web.state == State::Loading) {
                // Until both lists have come, nobody knows.
                self.gone.push((f.into(), n))
            }
        }
        self.known = known(fonts)
    }
    /// The elements of the page that name a family, and which.
    pub fn named(&self) -> impl Iterator<Item = (&Id, &str)> {
        self.of.iter().map(|(i, f)| (i, f.as_str()))
    }
    /// The elements the open list would give another font.
    pub fn waiting(&self, d: &Doc, page: Id) -> Option<Vec<Id>> {
        let from = self.replacing.as_ref()?;
        Some(self.naming(d, page, |f| if from == EVERY { self.gone.iter().any(|g| g.0.eq_ignore_ascii_case(f)) } else { f.eq_ignore_ascii_case(from) }))
    }
    /// The elements that name one of these families.
    fn naming<'a>(&'a self, d: &'a Doc, page: Id, which: impl Fn(&str) -> bool + 'a) -> Vec<Id> {
        let mut out: Vec<Id> = self.of.iter().filter(|(_, f)| which(f)).map(|(i, _)| *i).collect();
        out.retain(|i| *i == page || d.up(*i).last() == Some(page));
        out.sort();
        out
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Add(one) => {
            let l: Vec<String> = k.design.lacks.free.iter().filter(|f| one.as_ref().is_none_or(|o| o == *f)).filter_map(|f| k.design.fonts.web.named(f)).map(|f: &Free| f.id.clone()).collect();
            k.design.lacks.came.get_or_insert(0);
            for id in l {
                k.add_free(&id, false)
            }
        }
        Msg::Unfold => k.design.lacks.open = !k.design.lacks.open,
        Msg::PutAway => {
            let l = &mut k.design.lacks;
            l.seen.extend(l.free.iter().chain(l.gone.iter().map(|g| &g.0)).cloned());
            l.open = false
        }
        Msg::Select => {
            let e = &k.now().edit;
            let l = &k.design.lacks;
            let ids = l.naming(&e.doc, e.body(), |f| l.gone.iter().any(|g| g.0.eq_ignore_ascii_case(f)));
            let ids: Vec<Id> = ids.into_iter().filter(|i| e.doc.is_layer(*i)).collect();
            k.now_mut().edit.pick(ids)
        }
        Msg::Ask(f) => {
            k.design.lacks.replacing = Some(f);
            k.pop = Some(shell::Pop::Design(Pop::Instead))
        }
        Msg::Replace(from, to) => {
            k.pop = None;
            // One of the catalogue comes with it.
            let has = brought(k.now().edit.doc.sheets()).contains(&to) || k.design.fonts.of(&to).is_some();
            if let Some(id) = k.design.fonts.web.named(&to).filter(|_| !has).map(|f| f.id.clone()) {
                k.add_free(&id, false)
            }
            let e = &k.now().edit;
            let l = &k.design.lacks;
            let many = if from == EVERY { l.gone.len() } else { 1 };
            let from = if from == EVERY && many == 1 { l.gone[0].0.clone() } else { from };
            let ids = l.naming(&e.doc, e.body(), |f| if from == EVERY { l.gone.iter().any(|g| g.0.eq_ignore_ascii_case(f)) } else { f.eq_ignore_ascii_case(&from) });
            let d = &mut k.now_mut().edit.doc;
            d.begin("Replace font");
            let mut vars = kalka_parts::variables::Variables::of(d);
            let mut set = false;
            for id in ids {
                // One of a variable is changed there.
                let of = d.last_look(id, &["font-family"]).map(|f| vars.behind(d, id, f.1)).unwrap_or_default();
                if let [(v, mode)] = &of[..]
                    && !vars.broken
                {
                    set |= vars.set(v, *mode, &family_css(&to))
                } else {
                    d.set_style(id, "font-family", &family_css(&to))
                }
            }
            if set {
                vars.save(d, "Replace font");
            }
            d.commit();
            let words = if from == EVERY { say("{0} fonts replaced with {1}.", &[&many, &to]) } else { say("{0} replaced with {1}.", &[&from, &to]) };
            bell::done(k, words)
        }
    }
}

/// Fonts came from the catalogue, or did not: once all those asked for here have, it is said, unless one failed.
pub fn came(k: &mut Kalka, good: usize, bad: bool) {
    let Some(n) = &mut k.design.lacks.came else { return };
    *n += good;
    let n = *n;
    if bad || k.design.fonts.web.adding.is_empty() {
        k.design.lacks.came = None;
        if !bad && n > 0 {
            k.say_so(Tone::Done, if n == 1 { t("1 font added.").into() } else { say("{0} fonts added.", &[&n]) })
        }
    }
}

/// How wide the card is once open, how high its lists may be, and how high one line of them is.
const WIDE: f32 = 340.0;
const TALL: f32 = 380.0;
const ROW: f32 = 32.0;
const HEAD: f32 = bell::HIGH;

fn m(m: Msg) -> crate::Msg {
    msg(super::Msg::Lacks(m))
}

/// Where everything the app says comes, and with the same looks: a pill that says how many, however many there are, and opens on all of them.
/// How much room its line takes at the top of the canvas.
pub(crate) fn high(k: &Kalka) -> f32 {
    let l = &k.design.lacks;
    let on = !k.bare && l.free.iter().chain(l.gone.iter().map(|g| &g.0)).any(|f| !l.seen.contains(f));
    if on { HEAD + 8.0 } else { 0.0 }
}
pub fn view<'a>(k: &'a Kalka, ui: &mut U<'a>, stage: Rect) {
    let l = &k.design.lacks;
    let n = l.free.len() + l.gone.len();
    let on = l.free.iter().chain(l.gone.iter().map(|g| &g.0)).any(|f| !l.seen.contains(f));
    let a = bell::enters(ui, "lacks", on);
    let open = ui.ease("lacks-open", if l.open { 1.0 } else { 0.0 }, 0.26);
    if n == 0 || !on && a <= 0.01 {
        return;
    }
    let (mid, top, room) = bell::place(k, ui.window());
    let (mid, top) = (mid - stage.x, top - stage.y);
    let title = if !k.design.fonts.web.adding.is_empty() { t("Adding fonts…").into() } else if n == 1 { t("1 font to check").into() } else { say("{0} fonts to check", &[&n]) };
    let words = txt(13.0).medium().color(INK.fade(a));
    let pill = 10.0 + 20.0 + 9.0 + ui.width(&title, words).ceil() + 1.0 + 8.0 + 24.0 + 24.0 + 8.0;
    let pill = ui.ease("lacks-wide", pill, 0.22);
    let wide = pill + (WIDE.min(room - 24.0) - pill) * open;
    let group = |rows: usize| if rows > 0 { 36.0 + rows as f32 * ROW + 6.0 } else { 0.0 };
    let lists = (group(l.free.len()) + group(l.gone.len())).min(TALL).min((stage.h - top - HEAD - 80.0).max(ROW * 3.0));
    let lists = ui.ease("lacks-tall", lists, 0.22);
    // What the app says meanwhile takes the place, and this one makes room under it.
    let top = top + bell::under(k, ui, "lacks", &[bell::now(k), k.files.said()]);
    let place = Float::At((mid - wide / 2.0).round(), bell::slides(top, a));
    let look = bell::ground(a).w(wide).round(HEAD / 2.0 - 4.0 * open);
    let drawn = ui.comes("lacks-mark", 0.8);
    ui.col("lacks", look.float(place), |ui| {
        ui.row("head", bx().fill_w().h(HEAD).mid().pads(10.0, 0.0, 8.0, 0.0), |ui| {
            ui.row("open", bx().fill().mid(), |ui| {
                bell::mark(ui, Tone::Asks, 20.0, a, drawn);
                ui.space(9.0);
                ui.text(title, words.fill());
                ui.icon(if l.open { Icon::ChevronUp } else { Icon::ChevronDown }, 12.0, INK_MUTED.fade(a));
                ui.space(6.0);
            })
            .on_click(m(Msg::Unfold));
            ui.row("x", bx().size(24.0, 24.0).center().round(12.0).hover(FIELD), |ui| {
                ui.icon(Icon::Close, 12.0, INK_MUTED.fade(a));
            })
            .on_click(m(Msg::PutAway))
            .tip(t("Close"), "");
        });
        if open > 0.01 {
            // As wide and as high as it will be: what is inside does not move while the card opens.
            ui.stack("body", bx().fill_w().h(lists * open).clip(), |ui| {
                ui.col("all", bx().w(WIDE - 2.0).h(lists).scroll().float(Float::At((wide - WIDE) / 2.0, 0.0)), |ui| {
                    free(ui, k, l);
                    gone(ui, k, l)
                });
            });
        }
    })
    // A press here is not one on the canvas under it.
    .on_pointer(|_| None);
}

/// The line over a list: what it holds, how many, and what is done to all of them.
fn over<'a>(ui: &mut U<'a>, words: &'static str, n: usize, deed: impl FnOnce(&mut U<'a>)) {
    ui.row("over", bx().fill_w().h(36.0).mid().gap(6.0).pads(14.0, 0.0, 8.0, 0.0), |ui| {
        ui.text(t(words), txt(12.0).color(INK_MUTED));
        ui.text(n.to_string(), txt(12.0).color(INK_FAINT).fill());
        deed(ui)
    });
}
fn line<'a>(ui: &mut U<'a>, f: &'a str, rest: impl FnOnce(&mut U<'a>)) {
    ui.row(f, bx().fill_w().h(ROW).mid().gap(8.0).pads(14.0, 0.0, 8.0, 0.0), |ui| {
        ui.text(f, txt(13.0).fill());
        rest(ui)
    });
}

/// What is done to one line: it has no ground of its own, so that twenty of them stay calm.
fn quiet(ui: &mut U, key: &str, words: &'static str, deed: crate::Msg) {
    ui.row(key, bx().h(24.0).center().round(6.0).pad_xy(8.0, 0.0).hover(FIELD_HOVER), |ui| {
        ui.text(words, txt(12.0).medium().color(INK_LABEL));
    })
    .on_click(deed);
}
/// The list of fonts, when it is open for this family.
fn instead<'a>(ui: &mut U<'a>, k: &'a Kalka, l: &'a Lacks, f: &str) {
    if k.pop == Some(shell::Pop::Design(Pop::Instead)) && l.replacing.as_deref() == Some(f) {
        shop::families(ui, k, None, Float::UnderRight(4.0))
    }
}

/// Those of the free catalogue, that come in one press.
fn free<'a>(ui: &mut U<'a>, k: &'a Kalka, l: &'a Lacks) {
    if l.free.is_empty() {
        return;
    }
    let adding = &k.design.fonts.web.adding;
    ui.col("free", bx().fill_w().pads(0.0, 0.0, 0.0, 6.0), |ui| {
        over(ui, "Can be added", l.free.len(), |ui| {
            if adding.is_empty() {
                ui.text_button("yes", t("Add all"), true, m(Msg::Add(None)));
            }
        });
        for f in &l.free {
            line(ui, f, |ui| {
                if k.design.fonts.web.named(f).is_some_and(|w| adding.contains(&w.id)) {
                    ui.text(t("Adding…"), txt(12.0).color(INK_MUTED));
                } else {
                    quiet(ui, "add", t("Add"), m(Msg::Add(Some(f.clone()))));
                }
            })
        }
    });
}

/// Those nothing here has, for which another stands in.
fn gone<'a>(ui: &mut U<'a>, k: &'a Kalka, l: &'a Lacks) {
    if l.gone.is_empty() {
        return;
    }
    ui.col("gone", bx().fill_w().pads(0.0, 0.0, 0.0, 6.0), |ui| {
        over(ui, "Not found anywhere", l.gone.len(), |ui| {
            ui.small_button("pick", Icon::Pointer, false, m(Msg::Select)).tip(t("Select layers"), "");
            ui.stack("all", bx(), |ui| {
                ui.text_button("b", t("Replace all…"), false, m(Msg::Ask(EVERY.into())));
                instead(ui, k, l, EVERY)
            });
        });
        for (f, n) in &l.gone {
            line(ui, f, |ui| {
                ui.text(if *n == 1 { t("1 layer").into() } else { say("{0} layers", &[n]) }, txt(12.0).color(INK_FAINT));
                ui.stack("replace", bx(), |ui| {
                    quiet(ui, "b", t("Replace…"), m(Msg::Ask(f.clone())));
                    instead(ui, k, l, f)
                });
            })
        }
    });
}
