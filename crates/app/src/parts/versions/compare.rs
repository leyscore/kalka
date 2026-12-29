// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a version differs by from the document on screen: each layer, variable, style or page that does,
//! seen on both sides. The person takes all of it back, or some.
use crate::bell::Tone;
use super::super::Pick;
use super::super::bits::*;
use super::super::books::review::beside;
use super::{Loaded, Which, git, is_comparing};
use crate::shell::Pop;
use crate::words::say;
use crate::{Kalka, t};
use kalka_canvas::{Load, STACK, Shot};
use kalka_doc::{Doc, Id, NONE};
use kalka_gfx::Gpu;
use kalka_ui::theme::*;
use kalka_ui::{Icon, Picture, Rect, bx, title, txt};
use kalka_versions::{Clash, Comparison, Difference, KeptKind, Shelf, Shift, bring, compare, compare_since};
use std::collections::HashSet;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, TryRecvError, channel};

#[derive(Clone, Debug)]
pub enum Msg {
    /// Shows a line.
    At(usize),
    /// Takes it or leaves it, by its place; a whole section by that of its head.
    Take(usize),
    All(bool),
    Go,
}
fn msg(m: Msg) -> crate::Msg {
    super::panel::msg(super::Msg::Compare(m))
}

const LINE_H: f32 = 44.0;
const SIDE: f32 = 900.0;
type Seen = (Option<(u32, u32, Vec<u8>)>, Option<Rect>);

/// A line of the list.
#[derive(Clone, Copy)]
enum Line {
    Head(usize),
    /// What changed of the page of a section itself.
    Page(usize),
    One(usize, usize),
}

pub(super) struct Review {
    which: Which,
    name: String,
    loaded: Loaded,
    cmp: Comparison,
    /// Of the document when it was compared.
    rev: u64,
    lines: Vec<Line>,
    /// The lines that are taken.
    on: HashSet<usize>,
    /// Those that this document changed too.
    met: HashSet<usize>,
    at: usize,
    pictures: [Option<(Picture, Option<Rect>)>; 2],
    /// The line the pictures are of.
    drawn: Option<usize>,
    work: Option<Receiver<[Seen; 2]>>,
}
impl Review {
    fn is_branch(&self) -> bool {
        matches!(self.which, Which::Branch(_))
    }
    fn difference(&self, i: usize) -> Option<&Difference> {
        match *self.lines.get(i)? {
            Line::Head(_) => None,
            Line::Page(s) => self.cmp.sections[s].page.as_ref(),
            Line::One(s, n) => self.cmp.sections[s].list.get(n),
        }
    }
    fn count(&self) -> usize {
        self.lines.iter().filter(|l| !matches!(l, Line::Head(_))).count()
    }
    /// The lines of the section of a head.
    fn under(&self, head: usize) -> Vec<usize> {
        (head + 1..self.lines.len()).take_while(|i| !matches!(self.lines[*i], Line::Head(_))).collect()
    }

    fn compare(&mut self, d: &Doc) {
        let old: HashSet<(Id, Id)> = (0..self.lines.len()).filter(|i| !self.on.contains(i)).filter_map(|i| self.difference(i)).map(|x| (x.a, x.b)).collect();
        let first = self.lines.is_empty();
        self.cmp = differ(d, &self.loaded);
        self.rev = d.rev();
        self.lines.clear();
        for (s, x) in self.cmp.sections.iter().enumerate() {
            self.lines.push(Line::Head(s));
            self.lines.extend(x.page.iter().map(|_| Line::Page(s)));
            self.lines.extend((0..x.list.len()).map(|n| Line::One(s, n)))
        }
        // What both changed stays as it is here, unless the person says otherwise.
        let both: HashSet<usize> = self.cmp.clashes.iter().filter_map(|c| if let Clash::Both(f) = c { Some(*f) } else { None }).collect();
        let gone: HashSet<Id> = self.cmp.clashes.iter().filter_map(|c| if let Clash::Gone(a) = c { Some(*a) } else { None }).collect();
        let of = |i: &usize| self.difference(*i);
        let met: HashSet<usize> = (0..self.lines.len()).filter(|i| of(i).is_some_and(|x| x.facts().any(|f| both.contains(&f)) || gone.contains(&x.a))).collect();
        self.on = (0..self.lines.len()).filter(|i| of(i).is_some_and(|x| if first { !met.contains(i) } else { !old.contains(&(x.a, x.b)) })).collect();
        self.met = met;
        self.at = self.at.max(1).min(self.lines.len().saturating_sub(1));
        self.drawn = None
    }
}

fn differ(d: &Doc, l: &Loaded) -> Comparison {
    match &l.base {
        Some(base) => compare_since(base, d, &l.doc),
        None => compare(d, &l.doc),
    }
}

pub(super) fn open(k: &mut Kalka, which: Which, name: String, loaded: Loaded) {
    let d = &k.now().edit.doc;
    let (cmp, rev) = (differ(d, &loaded), d.rev());
    let mut r = Review { which, name, loaded, cmp, rev, lines: vec![], on: HashSet::new(), met: HashSet::new(), at: 0, pictures: [None; 2], drawn: None, work: None };
    r.compare(d);
    // The pictures of one still open are given back to the card by `follow`.
    if let Some(old) = k.parts.versions.review.take() {
        r.pictures = old.pictures
    }
    k.parts.versions.review = Some(r);
    k.pop = Some(Pop::Parts(Pick::Compare))
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    let Some(r) = &mut k.parts.versions.review else { return };
    match m {
        Msg::At(i) => r.at = i,
        Msg::Take(i) => {
            let all = if matches!(r.lines.get(i), Some(Line::Head(_))) { r.under(i) } else { vec![i] };
            let on = all.iter().all(|i| r.on.contains(i));
            for i in all {
                if on {
                    r.on.remove(&i);
                } else {
                    r.on.insert(i);
                }
            }
        }
        Msg::All(true) => r.on = (0..r.lines.len()).filter(|i| r.difference(*i).is_some()).collect(),
        Msg::All(false) => r.on.clear(),
        Msg::Go => take(k),
    }
}

/// Brings what was chosen into the document, as one step to undo.
fn take(k: &mut Kalka) {
    let Some(r) = &k.parts.versions.review else { return };
    let branch = r.is_branch();
    if r.rev != k.now().edit.doc.rev() {
        k.notice = Some(t("The document changed meanwhile. Look at it once more.").into());
        return;
    }
    if !branch {
        // What is there now is a version too.
        k.keep_version(KeptKind::Before, "", None)
    }
    let Some(r) = k.parts.versions.review.take() else { return };
    let tab = k.now_mut();
    for (f, b) in r.loaded.added.iter().filter(|f| !tab.files.has(f.0)) {
        tab.files.add(f, b)
    }
    // All of it makes the document what the version is, to the letter.
    let whole = !branch && r.on.len() == r.count();
    let some: Vec<usize> = r.on.iter().filter_map(|i| r.difference(*i)).flat_map(|d| d.facts()).collect();
    let label = if branch { "Merge a branch" } else { "Go back to a version" };
    let e = &mut tab.edit;
    let left = bring(&mut e.doc, &r.loaded.doc, &r.cmp, (!whole).then_some(&some[..]), label);
    let kept: Vec<Id> = e.picked().iter().copied().filter(|i| e.doc.page_of(*i) == Some(e.page)).collect();
    if e.page >= e.doc.pages().len() {
        e.go_to_page(0)
    } else {
        e.pick(kept)
    }
    k.pop = None;
    match (&r.which, left) {
        (_, None) => k.notice = Some(t("The document changed meanwhile. Look at it once more.").into()),
        (Which::Branch(b), _) => git::act(k, git::Deed::Merged(b.clone())),
        (_, Some(0)) if whole => k.say_so(Tone::Done, say("This is “{0}” again. What there was before is kept too.", &[&r.name])),
        (_, Some(0)) => k.say_so(Tone::Done, say("Taken from “{0}”. What there was before is kept too.", &[&r.name])),
        (_, Some(n)) => k.notice = Some(say("Changes that found no place here: {0}.", &[&n])),
    }
    k.parts.versions.review = Some(Review { which: Which::Kept(String::new()), ..r })
}

fn board(d: &Doc, id: Id) -> Option<Id> {
    if id == NONE || !d.has(id) {
        return None;
    }
    d.artboard_of(id).or_else(|| d.layers(id).next().filter(|b| d.is_artboard(*b)))
}

/// Has both sides of the line shown drawn, on another thread.
pub(super) fn follow(k: &mut Kalka, gpu: &mut Gpu) {
    let shown = is_comparing(k);
    let wake = k.wake.clone();
    let Some(mut r) = k.parts.versions.review.take() else { return };
    if !shown {
        for (p, _) in r.pictures.iter_mut().filter_map(Option::take) {
            gpu.free(p)
        }
        return;
    }
    let tab = &k.tabs[k.tab];
    let d = &tab.edit.doc;
    if r.rev != d.rev() && !d.is_editing() {
        r.compare(d)
    }
    if let Some(w) = &r.work {
        match w.try_recv() {
            Ok(came) => {
                for (to, (new, lit)) in r.pictures.iter_mut().zip(came) {
                    if let Some((old, _)) = to.take() {
                        gpu.free(old)
                    }
                    *to = new.and_then(|(w, h, px)| Some((gpu.add(w, h, &px)?, lit)))
                }
                r.work = None
            }
            Err(TryRecvError::Disconnected) => r.work = None,
            Err(TryRecvError::Empty) => {}
        }
    }
    if r.work.is_none() && r.drawn != Some(r.at) {
        let (a, b) = r.difference(r.at).map_or((NONE, NONE), |x| (x.a, x.b));
        let (mut left, mut right) = (board(d, a), board(&r.loaded.doc, b));
        // Where it is not, what is around it still shows.
        left = left.or_else(|| r.cmp.from(right?)).filter(|i| d.has(*i));
        right = right.or_else(|| r.cmp.to(left?));
        let here = tab.files.clone();
        let there = (r.loaded.added.clone(), tab.files.clone(), r.loaded.folder.clone());
        let now: Load = Arc::new(move |f| here.data(f));
        let then: Load = Arc::new(move |f| there.0.get(f).map(|b| b.to_vec()).or_else(|| there.1.read(f)).or_else(|| there.2.read(f)).map(Into::into));
        let shots = [left.map(|i| (Shot::at(d, i, now), i, a)), right.map(|i| (Shot::at(&r.loaded.doc, i, then), i, b))];
        let (tell, got) = channel();
        let draw = move || {
            let seen = shots.map(|s| {
                let Some((shot, board, id)) = s else { return (None, None) };
                let page = shot.open();
                let all = page.layers();
                let rect = |i: Id| all.iter().find(|l| l.id == i).map(|l| l.rect);
                let lit = rect(id).filter(|_| id != board).zip(rect(board)).map(|(r, b)| Rect::new((r.x - b.x) / b.w, (r.y - b.y) / b.h, r.w / b.w, r.h / b.h));
                (page.small(SIDE), lit)
            });
            if tell.send(seen).is_ok() {
                wake()
            }
        };
        r.work = kalka_here::thread::Builder::new().stack_size(STACK).spawn(draw).is_ok().then_some(got);
        r.drawn = Some(r.at)
    }
    k.parts.versions.review = Some(r)
}

// ---- the window

fn icon(s: Shift) -> (Icon, Ink) {
    match s {
        Shift::Added => (Icon::Plus, Ink::new(0x5fd39a, 0x15803d)),
        Shift::Removed => (Icon::Minus, DANGER),
        Shift::Changed => (Icon::Pencil, INK_FAINT),
    }
}
/// What taking a line does.
fn does(d: &Difference, branch: bool) -> String {
    match d.shift {
        Shift::Added if branch => t("Added").into(),
        Shift::Added => t("Comes back").into(),
        Shift::Removed if branch => t("Removed").into(),
        Shift::Removed => t("Goes away").into(),
        Shift::Changed => d.parts.iter().map(|p| t(p.family.label())).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(", "),
    }
}

pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let Some(r) = k.parts.versions.review.as_ref().filter(|_| is_comparing(k)) else { return };
    let (w, h) = ui.window();
    let n = r.count();
    let (name, more) = if r.is_branch() { (say("Merge “{0}”", &[&r.name]), t("What this branch changed since it began")) } else { (r.name.clone(), t("What this version differs by from what is on the canvas")) };
    ui.dialog("compare", (w - 80.0).min(1080.0), CLOSE, |ui| {
        ui.dialog_head(&name, more, CLOSE);
        let high = (h - 240.0).clamp(220.0, 560.0);
        if n == 0 {
            ui.col("same", bx().fill_w().h(high.min(260.0)).center().gap(10.0), |ui| {
                ui.icon(Icon::Tick, 20.0, INK_FAINT);
                ui.text(t("Nothing differs"), txt(13.0).color(INK_MUTED));
            });
        } else {
            ui.row("body", bx().fill_w().h(high).gap(12.0).pads(12.0, 0.0, 20.0, 0.0), |ui| {
                ui.list("lines", bx().w(308.0).fill_h(), r.lines.len(), LINE_H, None, |ui, i| line(ui, r, i));
                sides(ui, r)
            });
        }
        ui.row("foot", bx().fill_w().h(62.0).mid().gap(8.0).pad_xy(20.0, 0.0), |ui| {
            if n > 0 {
                let all = r.on.len() == n;
                ui.check("all", t("All of it"), all, msg(Msg::All(!all)));
            }
            ui.push();
            if !r.is_branch() {
                ui.text_button("open", t("Open in a new tab"), false, super::panel::msg(super::Msg::Open(r.which.clone(), r.name.clone())));
            }
            let words = match (r.is_branch(), r.on.len() == n) {
                (true, true) => t("Merge").into(),
                (true, false) => say("Merge {0} of {1}", &[&r.on.len(), &n]),
                (false, true) => t("Go back to this version").into(),
                (false, false) => say("Take back {0} of {1}", &[&r.on.len(), &n]),
            };
            // Taking nothing of a branch still says that it was looked at.
            button(ui, "go", &words, if r.is_branch() { true } else { !r.on.is_empty() }, msg(Msg::Go))
        });
    })
}

fn tick(ui: &mut U, on: bool, some: bool, m: crate::Msg) {
    let (bg, edge) = if on || some { (ACCENT, ACCENT) } else { (Ink::CLEAR, INK.fade(0.25)) };
    ui.row("tick", bx().size(28.0, LINE_H).center(), |ui| {
        ui.row("box", bx().size(16.0, 16.0).center().round(4.0).bg(bg).border(edge), |ui| {
            if on || some {
                ui.icon(if on { Icon::Tick } else { Icon::Minus }, 12.0, Ink::WHITE);
            }
        });
    })
    .on_click(m);
}

fn line<'a>(ui: &mut U<'a>, r: &'a Review, i: usize) {
    if let Line::Head(s) = r.lines[i] {
        let s = &r.cmp.sections[s];
        let all = r.under(i);
        let on = all.iter().filter(|i| r.on.contains(i)).count();
        let name = match s.shelf {
            Shelf::Page => s.name.clone(),
            Shelf::Components => t("Components").into(),
            Shelf::Styles => t("Styles").into(),
            Shelf::Variables => t("Variables").into(),
        };
        ui.row(("head", i), bx().fill_w().h(LINE_H).mid().gap(4.0), |ui| {
            tick(ui, on == all.len(), on > 0, msg(Msg::Take(i)));
            ui.text(name, title().color(INK_MUTED).fill());
            ui.text(all.len().to_string(), txt(12.0).color(INK_FAINT));
            ui.space(6.0)
        });
        return;
    }
    let Some(d) = r.difference(i) else { return };
    let on = r.at == i;
    let (sign, ink) = icon(d.shift);
    ui.row(("line", i), bx().fill_w().h(LINE_H).mid().gap(4.0).pads(0.0, 0.0, 8.0, 0.0).round(6.0).bg(if on { FIELD } else { Ink::CLEAR }).hover(if on { FIELD } else { HOVER }), |ui| {
        tick(ui, r.on.contains(&i), false, msg(Msg::Take(i)));
        ui.icon(sign, 12.0, ink);
        ui.space(2.0);
        ui.col("words", bx().fill_w().gap(1.0), |ui| {
            let name = if matches!(r.lines[i], Line::Page(_)) { t("The page").into() } else if d.name.is_empty() { t("Untitled").into() } else { d.name.clone() };
            ui.text(name, txt(13.0).fill());
            let mut more = does(d, r.is_branch());
            if !d.of.is_empty() {
                more = format!("{more}, {}", d.of).trim_start_matches(", ").into()
            }
            ui.text(more, txt(12.0).color(INK_FAINT).fill());
        });
        if r.met.contains(&i) {
            ui.row("met", bx().size(16.0, 16.0).center(), |ui| {
                ui.icon(Icon::Alert, 14.0, WARN);
            }).tip(t("Changed here too"), "");
        }
    })
    .on_click(msg(Msg::At(i)));
}

fn sides(ui: &mut U, r: &Review) {
    if r.pictures.iter().all(Option::is_none) {
        ui.col("none", bx().fill().center().round(10.0).bg(FIELD), |ui| {
            if r.work.is_none() {
                ui.text(t("This one has no picture"), txt(13.0).color(INK_FAINT));
            }
        });
        return;
    }
    let part = |i: usize| (r.pictures[i].map(|p| p.0), r.pictures[i].and_then(|p| p.1));
    ui.col("both", bx().fill().round(10.0).bg(FIELD).clip(), |ui| {
        ui.row("sides", bx().fill(), |ui| {
            let (a, b) = (part(0), part(1));
            beside(ui, 0, a.0, a.1, 1.0, t("Now"));
            ui.rect("edge", bx().w(1.0).fill_h().bg(LINE));
            beside(ui, 1, b.0, b.1, 1.0, if r.is_branch() { &r.name } else { t("This version") });
        });
    });
}
