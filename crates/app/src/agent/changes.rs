// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What came of an answer, in pictures: the frames it made, side by side, and one of those it changed, large, with
//! the others small under it. A line is dragged across it from what it was to what it is, cut to where they differ;
//! when only its animation changed, it plays. A frame is noted at the first call that names it, and nothing is drawn
//! before the answer ends, so an agent never waits for this. They are not kept on the disk.
use super::plays::{self, Film, Which, Wish};
use super::told::{self, Seen};
use crate::{Kalka, Tab, t};
use kalka_canvas::Shot;
use kalka_doc::{Doc, Id};
use kalka_gfx::{Gpu, Rect};
use kalka_prefs::Pictures;
use kalka_ui::theme::*;
use kalka_ui::{Act, Color, Cursor, Enter, Icon, Ink, Painter, Picture, Ui, bx, txt};
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::sync::mpsc::{Receiver, TryRecvError};

/// How many frames an answer changed it shows, how many new ones, and how many a conversation keeps.
const MOST: usize = 12;
const NEW: usize = 8;
const KEPT: usize = 36;
const GAP: f32 = 6.0;
/// How tall a row of new frames is, at most, and what is too low to be read.
const TALL: f32 = 236.0;
const LOW: f32 = 116.0;
/// The same for the large one, what is around it when it is narrow, and how high the small ones under it are.
const LARGE: f32 = 340.0;
const AROUND: f32 = 10.0;
const SMALL: f32 = 32.0;
/// Narrower, a frame is one of a phone.
const THIN: f32 = 600.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Msg {
    /// The line between before and after, from 0 to 1.
    Line(usize, Id, f32),
    /// This one is shown large.
    Look(usize, Id),
}

/// As many pixels across as the settings say.
fn across(p: Pictures) -> Option<u32> {
    match p {
        Pictures::Off => None,
        Pictures::Small => Some(240),
        Pictures::Medium => Some(640),
        Pictures::Large => Some(960),
    }
}

/// Two pictures of one size, not yet given to the graphics card. Of a new frame, or one whose animation alone
/// changed, there is no first one.
#[derive(Default)]
struct Pair {
    w: u32,
    h: u32,
    pixels: [Vec<u8>; 2],
}
struct One {
    /// The answer it is of.
    turn: usize,
    board: Id,
    name: String,
    pair: Pair,
    is_new: bool,
    /// What changed, in a few words.
    told: String,
    /// What is shown of the frame, from its corner, and the size of all of it.
    part: Rect,
    size: (f32, f32),
    /// Where the line stops by itself, from 0 to 1: on what changed.
    rest: f32,
    film: Option<Film>,
    shown: [Option<Picture>; 2],
    /// The same as JPEG files, for the phones of the person. Empty while none may come.
    files: [Vec<u8>; 2],
}
/// A frame an answer made or changed, for a phone.
pub(super) struct Told<'a> {
    pub board: Id,
    pub name: &'a str,
    pub files: &'a [Vec<u8>; 2],
}
fn jpeg(p: &Pair) -> [Vec<u8>; 2] {
    p.pixels.each_ref().map(|px| if px.is_empty() { vec![] } else { crate::agent::phone::jpeg(p.w, p.h, px).unwrap_or_default() })
}
impl One {
    /// Something of it can be seen.
    fn is_seen(&self) -> bool {
        self.pair.w > 0
    }
}
struct Was {
    board: Id,
    shot: Shot,
    seen: Seen,
}
#[derive(Default)]
pub(super) struct Changes {
    /// The frames this answer touches, as they were.
    was: Vec<Was>,
    /// Where the person left the line, and the frame each answer shows large.
    lines: HashMap<(usize, Id), f32>,
    large: HashMap<usize, Id>,
    coming: Vec<Receiver<Vec<One>>>,
    all: Vec<One>,
}
impl Changes {
    pub fn begin(&mut self) {
        self.was.clear()
    }
    /// Before a call runs: the frames it names, among those there were when the answer began.
    pub fn touches(&mut self, tab: &Tab, had: &[Id], tool: &str, args: &Map<String, Value>) {
        if self.was.len() < MOST && (tool == kalka_agent::RUN || kalka_agent::changing().any(|c| c == tool)) {
            args.values().for_each(|v| self.walk(tab, had, v, 0))
        }
    }
    fn walk(&mut self, tab: &Tab, had: &[Id], v: &Value, deep: usize) {
        match v {
            Value::String(s) => self.note(tab, had, s),
            Value::Array(a) if deep < 8 => a.iter().for_each(|v| self.walk(tab, had, v, deep + 1)),
            Value::Object(o) if deep < 8 => o.iter().for_each(|(k, v)| {
                self.note(tab, had, k);
                self.walk(tab, had, v, deep + 1)
            }),
            _ => {}
        }
    }
    fn note(&mut self, tab: &Tab, had: &[Id], s: &str) {
        let d = &tab.edit.doc;
        // Longer than any name of a layer: words or HTML.
        if s.len() > 80 || self.was.len() == MOST {
            return;
        }
        let Some(b) = kalka_agent::layer_named(d, s).and_then(|l| d.artboard_of(l)) else { return };
        if had.contains(&b) && !self.was.iter().any(|w| w.board == b) {
            self.was.push(Was { board: b, shot: Shot::at(d, b, kalka_agent::Desk::load(tab)), seen: Seen::of(d, b) })
        }
    }
    /// Pictures of the last answer are being drawn: they will push what is under them.
    pub fn are_coming(&self) -> bool {
        !self.coming.is_empty()
    }
    pub fn update(&mut self, m: Msg) {
        match m {
            Msg::Line(turn, b, at) => _ = self.lines.insert((turn, b), at.clamp(0.0, 1.0)),
            Msg::Look(turn, b) => _ = self.large.insert(turn, b),
        }
    }
    pub fn film(&mut self, turn: usize, board: Id) -> Option<&mut Film> {
        self.all.iter_mut().find(|o| (o.turn, o.board) == (turn, board))?.film.as_mut()
    }
    /// Those of an answer.
    pub fn told(&self, turn: usize) -> impl Iterator<Item = Told<'_>> {
        self.all.iter().filter(move |o| o.turn == turn).map(|o| Told { board: o.board, name: &o.name, files: &o.files })
    }
    /// All that is on the graphics card.
    pub fn shown(&self) -> impl Iterator<Item = Picture> + '_ {
        self.all.iter().flat_map(|o| o.shown).flatten()
    }
    pub fn give(&mut self, gpu: &mut Gpu, new: &mut Vec<Picture>) {
        for o in &mut self.all {
            for (p, s) in o.pair.pixels.iter_mut().zip(&mut o.shown).filter(|(p, _)| !p.is_empty()) {
                *s = gpu.add(o.pair.w, o.pair.h, &std::mem::take(p));
                new.extend(*s)
            }
        }
    }
    /// The pictures of an answer, paler once it was taken back.
    pub fn view<'a>(&'a self, ui: &mut Ui<'a, crate::Msg>, plays: &'a plays::State, chat: u64, turn: usize, is_back: bool, room: f32) {
        let alpha = if is_back { 0.35 } else { 1.0 };
        let new: Vec<&One> = self.all.iter().filter(|o| o.turn == turn && o.is_new).collect();
        let shapes: Vec<f32> = new.iter().map(|o| o.pair.w as f32 / o.pair.h as f32).collect();
        for (from, to, h) in rows(&shapes, room) {
            ui.row(("new", from), bx().fill_w().gap(GAP).enter(Enter::From(0.0, 10.0, 0.0)), |ui| {
                for (o, shape) in new[from..to].iter().zip(&shapes[from..to]) {
                    let w = (h * shape).min(room);
                    ui.col(o.board, bx().w(w).gap(5.0), |ui| {
                        picture(ui, "picture", o.shown[1], w, h, alpha);
                        // Under a thin one, its name would be cut after a few letters.
                        if w > 84.0 || to - from == 1 {
                            ui.text(o.name.as_str(), txt(12.0).line(16.0).color(INK_MUTED).fill());
                        }
                    })
                    .tip(o.name.as_str(), "")
                    .on_click(crate::Msg::Chat(super::chat::Msg::Changed(o.board)));
                }
            });
        }
        let all: Vec<&One> = self.all.iter().filter(|o| o.turn == turn && !o.is_new).collect();
        let seen: Vec<&One> = all.iter().copied().filter(|o| o.is_seen()).collect();
        let large = seen.iter().find(|o| self.large.get(&turn) == Some(&o.board)).or(seen.first()).copied();
        if let Some(o) = large {
            ui.col("change", bx().fill_w().gap(8.0).enter(Enter::From(0.0, 10.0, 0.0)), |ui| {
                self.one(ui, plays, (chat, turn, o.board), o, room, alpha);
                words(ui, o);
                if seen.len() > 1 {
                    small(ui, turn, &seen, o.board, room, alpha)
                }
            });
        }
        // Nothing of these is seen: they are only told.
        for o in all.iter().filter(|o| !o.is_seen()).take(3) {
            ui.col(("told", o.board), bx().fill_w().enter(Enter::From(0.0, 10.0, 0.0)), |ui| words(ui, o)).on_click(changed(o.board));
        }
    }
    /// The large picture: the line between before and after, or the animation.
    fn one<'a>(&'a self, ui: &mut Ui<'a, crate::Msg>, plays: &'a plays::State, of: Which, o: &'a One, room: f32, alpha: f32) {
        let shape = o.pair.w as f32 / o.pair.h as f32;
        // In a small window, what is said of it is seen with it.
        let tallest = LARGE.min(ui.window().1 * 0.4);
        let is_narrow = room / shape > tallest;
        let (w, h) = if is_narrow { (((tallest - 2.0 * AROUND) * shape).round(), (tallest - 2.0 * AROUND).round()) } else { (room, (room / shape).round()) };
        let (turn, board) = (o.turn, o.board);
        let line = self.lines.get(&(turn, board)).copied();
        let b = if is_narrow { bx().fill_w().center().pad_xy(0.0, AROUND).round(10.0).bg(FIELD) } else { bx().fill_w() };
        ui.row(("large", board), b, |ui| {
            let hot = ui.hot();
            // The line comes from the right, where all is as it was, and stops on what changed: it shows how it is used.
            let from = if line.is_none() && o.film.is_none() { ui.comes(("sweep", turn), 0.9) } else { 1.0 };
            let at = line.unwrap_or(1.0 - (1.0 - o.rest) * from);
            let (now, can_play) = (ui.time(), !ui.is_calm());
            let k = w / o.part.w;
            let p = ui.paint("picture", bx().size(w, h), move |c, r| {
                c.scene.rounded(r, [8.0; 4], FIELD.of(c.light), 0.0, Color::CLEAR);
                match &o.film {
                    Some(f) => {
                        let sight = c.scene.sight().cut(&r);
                        if can_play && !sight.is_empty() {
                            plays.wants(Wish { of, at: (r.x - o.part.x * k, r.y - o.part.y * k), zoom: k, size: o.size, sight, hot }, !f.seen)
                        }
                        if plays.is_on(of) {
                            // An edge that is scrolled out has no corners.
                            plays.draw(c, if sight == r { 8.0 } else { 0.0 })
                        } else if let Some(p) = o.shown[1] {
                            c.scene.image(r, p, 8.0, alpha)
                        }
                        match plays.share(of, now) {
                            Some(s) if s < 1.0 => c.round(Rect::new(r.x + 8.0, r.bottom() - 8.0, (r.w - 16.0) * s, 2.0), 1.0, ACCENT),
                            _ if can_play => {
                                let b = Rect::new(r.x + 8.0, r.bottom() - 32.0, 24.0, 24.0);
                                c.round(b, 12.0, SHADE);
                                c.icon(Icon::Play, b.grown(-6.0), WHITE)
                            }
                            _ => {}
                        }
                    }
                    None => split(c, r, o.shown, at, alpha),
                }
                c.scene.rounded(r, [8.0; 4], Color::CLEAR, 1.0, if hot { INK_FAINT } else { LINE }.of(c.light))
            });
            let p = p.on_click(changed(board));
            if o.film.is_none() {
                p.on_drag(move |p| matches!(p.act, Act::Drag | Act::Up).then(|| crate::Msg::Chat(super::chat::Msg::Change(Msg::Line(turn, board, p.x / p.rect.w.max(1.0)))))).cursor(Cursor::SizeX);
            }
        });
    }
}
fn changed(b: Id) -> crate::Msg {
    crate::Msg::Chat(super::chat::Msg::Changed(b))
}
const SHADE: Ink = Ink::same(0x000000a6);
const WHITE: Ink = Ink::same(0xffffffff);
/// Before on the left of the line, after on its right.
fn split(c: &mut Painter, r: Rect, shown: [Option<Picture>; 2], at: f32, alpha: f32) {
    let x = (r.x + r.w * at).round();
    let halves = [Rect::new(r.x, r.y, x - r.x, r.h), Rect::new(x, r.y, r.right() - x, r.h)];
    for (i, half) in halves.into_iter().enumerate() {
        if let Some(p) = shown[i].filter(|_| half.w > 0.0) {
            c.scene.push_clip(half);
            c.scene.image(r, p, 8.0, alpha);
            c.scene.pop_clip()
        }
        // Its name, as long as there is room for it.
        let (s, f) = (t(["Before", "After"][i]), txt(11.0).medium().color(WHITE));
        let w = c.width(s, f) + 14.0;
        if half.w > w + 26.0 {
            let b = Rect::new(if i == 0 { r.x + 8.0 } else { r.right() - 8.0 - w }, r.bottom() - 28.0, w, 20.0);
            c.round(b, 10.0, SHADE);
            c.words(s, f, b.x + 7.0, b.y + 2.0);
        }
    }
    c.scene.push_clip(r);
    c.fill(Rect::new(x - 2.0, r.y, 4.0, r.h), Ink::same(0x00000059));
    c.fill(Rect::new(x - 1.0, r.y, 2.0, r.h), WHITE);
    // Low, between the two names: in the middle it would hide what changed.
    let y = r.bottom() - 18.0;
    c.scene.shadow(Rect::new(x - 12.0, y - 12.0, 24.0, 24.0), 12.0, 8.0, Color::BLACK.fade(0.35));
    c.round(Rect::new(x - 12.0, y - 12.0, 24.0, 24.0), 12.0, WHITE);
    for side in [-1.0, 1.0] {
        let (tip, back) = ((x + side * 7.0, y), x + side * 3.5);
        c.line((back, y - 3.5), tip, 1.5, Ink::same(0x333333ff));
        c.line((back, y + 3.5), tip, 1.5, Ink::same(0x333333ff))
    }
    c.scene.pop_clip()
}
/// The frame's name, and what changed in it.
fn words(ui: &mut Ui<'_, crate::Msg>, o: &One) {
    ui.col("words", bx().fill_w().gap(1.0), |ui| {
        ui.text(o.name.as_str(), txt(12.0).medium().line(17.0).fill());
        if !o.told.is_empty() {
            ui.text(o.told.as_str(), txt(12.0).line(17.0).color(INK_MUTED).wrap().fill());
        }
    });
}
/// The frames that changed, small: a press shows one large, and goes to it.
fn small(ui: &mut Ui<'_, crate::Msg>, turn: usize, all: &[&One], on: Id, room: f32, alpha: f32) {
    let side = |o: &One| (SMALL * o.pair.w as f32 / o.pair.h as f32).clamp(24.0, 64.0);
    let mut from = 0;
    while from < all.len() {
        let (mut to, mut w) = (from, 0.0);
        while to < all.len() && (to == from || w + side(all[to]) <= room) {
            w += side(all[to]) + GAP;
            to += 1
        }
        ui.row(("small", from), bx().gap(GAP), |ui| {
            for o in &all[from..to] {
                let (w, p, is_on, shape) = (side(o), o.shown[1], o.board == on, o.pair.w as f32 / o.pair.h as f32);
                ui.stack(o.board, bx().size(w, SMALL), |ui| {
                    let edge = if is_on { ACCENT } else if ui.hot() { INK_FAINT } else { LINE };
                    ui.paint("picture", bx().size(w, SMALL), move |c, r| {
                        c.scene.rounded(r, [6.0; 4], FIELD.of(c.light), 0.0, Color::CLEAR);
                        if let Some(p) = p {
                            // Its middle, when it is of another shape.
                            let (iw, ih) = (r.w.max(r.h * shape), r.h.max(r.w / shape));
                            c.scene.push_round_clip(r, 6.0);
                            c.scene.image(Rect::new(r.x + (r.w - iw) / 2.0, r.y + (r.h - ih) / 2.0, iw, ih), p, 0.0, if is_on { alpha } else { alpha * 0.7 });
                            c.scene.pop_clip()
                        }
                        c.scene.rounded(r, [6.0; 4], Color::CLEAR, if is_on { 1.5 } else { 1.0 }, edge.of(c.light))
                    });
                })
                .tip(o.name.as_str(), "")
                .on_click(crate::Msg::Chat(super::chat::Msg::Change(Msg::Look(turn, o.board))));
            }
        });
        from = to
    }
}
fn picture(ui: &mut Ui<'_, crate::Msg>, key: &str, p: Option<Picture>, w: f32, h: f32, alpha: f32) {
    let is_hot = ui.hot();
    ui.paint(key, bx().size(w, h), move |c, r| {
        c.scene.rounded(r, [8.0; 4], FIELD.of(c.light), 0.0, kalka_ui::Color::CLEAR);
        if let Some(p) = p {
            c.scene.image(r, p, 8.0, alpha)
        }
        let edge = if is_hot { INK_FAINT } else { LINE };
        c.scene.rounded(r, [8.0; 4], kalka_ui::Color::CLEAR, if is_hot { 1.5 } else { 1.0 }, edge.of(c.light))
    });
}
/// Frames side by side at one height, as many in a row as can still be read: from, to, and how tall. A shape
/// is how wide one is for its height.
fn rows(shapes: &[f32], room: f32) -> Vec<(usize, usize, f32)> {
    let tall = |a: &[f32]| ((room - GAP * (a.len() - 1) as f32) / a.iter().sum::<f32>()).min(TALL);
    let mut all = vec![];
    let mut from = 0;
    while from < shapes.len() {
        let mut to = from + 1;
        while to < shapes.len() && tall(&shapes[from..to + 1]) >= LOW {
            to += 1
        }
        all.push((from, to, tall(&shapes[from..to]).round()));
        from = to
    }
    all
}

/// An answer is over, well or not: what it touched is drawn on a thread, as it was and as it is.
pub(super) fn ended(k: &mut Kalka, i: usize) {
    let c = &mut k.agents.chats[i];
    let was = std::mem::take(&mut c.changes.was);
    let (Some(px), Some(tab)) = (across(k.own.prefs.change_pictures), k.tabs.iter().find(|t| c.is_of(t))) else { return };
    let turn = c.turns.iter().rposition(|t| !t.waits).unwrap_or(0);
    let d: &Doc = &tab.edit.doc;
    let answer: String = c.turns.get(turn).map_or(String::new(), |t| t.parts.iter().filter_map(|p| if let super::chat::Part::Words(w) = p { Some(w.as_str()) } else { None }).collect::<Vec<_>>().join("\n"));
    let two = |w: Was| {
        let b = w.board;
        let shot = (d.has(b) && d.is_artboard(b)).then(|| Shot::at(d, b, kalka_agent::Desk::load(tab)))?;
        let (seen, name) = (Seen::of(d, b), d.layer_name(b));
        let found = told::found(&w.seen, &seen, d.attr(b, kalka_doc::name::KALKA_ID));
        let is_drawn = shot.sum() != w.shot.sum();
        if found.is_none() && !is_drawn {
            return None;
        }
        let film = seen.moves_anew(&w.seen).then(|| crate::export::excerpt(d, &[b])).flatten().map(|part| Film { part, long: seen.long(), seen: false });
        let told = told::quoted(&answer, &name).or(found).unwrap_or_default();
        Some(Touched { board: b, name, told, was: w.shot, now: shot, is_drawn, film, moving: seen.moving })
    };
    let all: Vec<_> = was.into_iter().filter_map(two).collect();
    let new = c.worker.making().iter().copied().filter(|b| d.has(*b) && d.is_artboard(*b) && !c.had.contains(b)).take(NEW);
    let new: Vec<_> = new.map(|b| (b, d.layer_name(b), is_thin(d, b), Shot::at(d, b, kalka_agent::Desk::load(tab)))).collect();
    if all.is_empty() && new.is_empty() {
        return;
    }
    let phones = k.own.prefs.remote_phone;
    let draw = move || {
        let made = |(board, name, thin, s): (Id, String, bool, Shot)| {
            // One for a phone is shown small, and whole; a longer page by its top.
            let px = if thin { px / 2 } else { px };
            let mut all = whole(s, px)?;
            let px = px as usize;
            let h = Some(all.len() / (px * 4)).filter(|h| *h < px * 9 / 4).unwrap_or(px * 5 / 4).clamp(1, 1024);
            all.truncate(h * px * 4);
            Some(One { turn, board, name, pair: Pair { w: px as u32, h: h as u32, pixels: [vec![], all] }, is_new: true, told: String::new(), part: Rect::default(), size: (0.0, 0.0), rest: 0.5, film: None, shown: [None; 2], files: Default::default() })
        };
        let one = |t: Touched| compared(t, turn, px);
        let mut all: Vec<One> = new.into_iter().filter_map(made).chain(all.into_iter().map(one)).collect();
        if phones {
            all.iter_mut().for_each(|o| o.files = jpeg(&o.pair))
        }
        all
    };
    let told = k.apart_deep(draw);
    k.agents.chats[i].changes.coming.extend(told)
}
pub(super) fn follow(k: &mut Kalka) {
    for c in &mut k.agents.chats {
        let c = &mut c.changes;
        let all = &mut c.all;
        c.coming.retain(|r| match r.try_recv() {
            Ok(new) => {
                all.extend(new);
                false
            }
            Err(e) => e == TryRecvError::Empty,
        });
        all.drain(..all.len().saturating_sub(KEPT));
    }
}

/// Whether a frame says it is as narrow as a phone.
fn is_thin(d: &Doc, b: Id) -> bool {
    kalka_doc::px(&d.look(b, "width")).is_some_and(|w| w < 600.0)
}
/// A whole frame, `px` across.
fn whole(s: Shot, px: u32) -> Option<Vec<u8>> {
    let eyes = s.open();
    let r = eyes.seen().into_iter().find(|s| !s.words)?.rect;
    if r.w < 1.0 || r.h < 1.0 {
        return None;
    }
    // Rounded up, so that a line of pixels is never one short.
    let k = px as f32 / r.w;
    let (w, _, all) = eyes.picture(Rect::new(r.x, r.y, r.w, r.h.min(8000.0 / k)), k);
    (w == px).then_some(all)
}
/// A frame an answer changed, to be drawn on a thread.
struct Touched {
    board: Id,
    name: String,
    told: String,
    was: Shot,
    now: Shot,
    is_drawn: bool,
    film: Option<Film>,
    moving: Vec<Id>,
}
/// How wide a frame is drawn to see where it differs.
const ROUGH: f32 = 480.0;
fn compared(o: Touched, turn: usize, px: u32) -> One {
    let mut one = One { turn, board: o.board, name: o.name, pair: Pair::default(), is_new: false, told: o.told, part: Rect::default(), size: (0.0, 0.0), rest: 0.5, film: None, shown: [None; 2], files: Default::default() };
    if !o.is_drawn && o.film.is_none() {
        return one;
    }
    let (was, now) = (o.was.open(), o.now.open());
    let frame = |e: &kalka_canvas::Eyes| e.seen().into_iter().find(|s| !s.words).map(|s| s.rect).filter(|r| r.w >= 1.0 && r.h >= 1.0);
    let (Some(a), Some(b)) = (frame(&was), frame(&now)) else { return one };
    let size = (a.w.max(b.w), a.h.max(b.h));
    let k = (ROUGH / size.0).min(1.0);
    let whole = Rect::new(b.x, b.y, size.0, size.1.min(8000.0 / k));
    let (w, _, before) = was.picture(whole, k);
    let after = now.picture(whole, k).2;
    let differs = differ(&before, &after, w).map(|(r, share)| (r.scaled(1.0 / k), share));
    // Making layers move may cut a drawing in two and shift its edges by a hair: that is not what changed.
    let film = o.film.filter(|_| differs.is_none_or(|d| d.1 < 0.01));
    let what = if film.is_some() {
        let moving = now.seen().into_iter().filter(|s| !s.words && o.moving.contains(&s.id)).map(|s| s.rect.moved(-b.x, -b.y)).reduce(|a, b| a.around(&b));
        moving.unwrap_or(Rect::new(0.0, 0.0, size.0, size.1))
    } else {
        match differs {
            Some(d) => d.0,
            None => return one,
        }
    };
    let part = around(what, size);
    // Twice as many pixels as points, for a picture as wide as the panel; those of the settings when it is larger.
    let scale = (px as f32 / part.w).clamp(0.1, 3.0);
    let at = part.moved(b.x, b.y);
    let (w, h, after) = now.picture(at, scale);
    let before = if film.is_some() { vec![] } else { was.picture(at, scale).2 };
    one.pair = Pair { w, h, pixels: [before, after] };
    (one.part, one.size, one.film) = (part, size, film);
    one.rest = ((what.center().0 - part.x) / part.w).clamp(0.2, 0.8);
    one
}
/// What is shown of a frame so that `what` is seen well: some of what is around it, neither a thin line nor a tall
/// page. A phone's may be shown whole.
fn around(what: Rect, (w, h): (f32, f32)) -> Rect {
    let tallest = if w < THIN { 2.2 } else { 1.0 };
    let high = what.h * 1.25 + 32.0;
    let wide = (what.w * 1.25 + 32.0).max(THIN * 0.65).max(high / 1.25).min(w);
    let high = high.clamp(wide * 0.5, wide * tallest).min(h);
    let (x, y) = what.center();
    // In the middle, unless it is too tall: then its top.
    let y = if what.h > high { what.y - 12.0 } else { y - high / 2.0 };
    Rect::new((x - wide / 2.0).clamp(0.0, w - wide), y.clamp(0.0, h - high), wide, high)
}
/// Where two pictures of one size differ to the eye, and how much of them does. Nothing when they look the same.
fn differ(a: &[u8], b: &[u8], w: u32) -> Option<(Rect, f32)> {
    let (mut x0, mut y0, mut x1, mut y1, mut count) = (u32::MAX, u32::MAX, 0, 0, 0u32);
    for (i, (p, q)) in a.chunks_exact(4).zip(b.chunks_exact(4)).enumerate() {
        if p != q && p.iter().zip(q).any(|(p, q)| p.abs_diff(*q) > 9) {
            let (x, y) = (i as u32 % w, i as u32 / w);
            (x0, y0, x1, y1, count) = (x0.min(x), y0.min(y), x1.max(x + 1), y1.max(y + 1), count + 1)
        }
    }
    (count > 3).then(|| (Rect::new(x0 as f32, y0 as f32, (x1 - x0) as f32, (y1 - y0) as f32), count as f32 * 4.0 / a.len().max(1) as f32))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_share_a_row_while_they_can_be_read() {
        // A page and its phone, then two pages.
        let of = |s: &[f32]| rows(s, 274.0).iter().map(|r| (r.0, r.1)).collect::<Vec<_>>();
        assert_eq!(of(&[1.4, 0.46]), [(0, 2)]);
        assert_eq!(of(&[1.4, 1.4]), [(0, 1), (1, 2)]);
        assert_eq!(of(&[0.46, 0.46, 0.46, 0.46, 0.46]), [(0, 4), (4, 5)]);
        assert_eq!(rows(&[0.46], 274.0)[0].2, TALL);
        assert!(of(&[]).is_empty());
    }
    #[test]
    fn what_differs_is_in_the_middle_of_what_is_shown() {
        let page = |dark: Rect| (0..300u32 * 80).flat_map(|i| [if dark.holds((i % 80) as f32, (i / 80) as f32) { 0 } else { 255 }; 4]).collect::<Vec<u8>>();
        let none = page(Rect::default());
        assert!(differ(&none, &none, 80).is_none());
        let (r, share) = differ(&none, &page(Rect::new(10.0, 200.0, 20.0, 30.0)), 80).unwrap();
        assert_eq!((r.x, r.y, r.w, r.h, share), (10.0, 200.0, 20.0, 30.0, 0.025));
        // A button of a large page is seen close, a phone whole, a long page by the top of what changed.
        let p = around(Rect::new(1000.0, 600.0, 120.0, 40.0), (1440.0, 900.0));
        assert!(p.w < 500.0 && p.center() == (1060.0, 620.0), "{p:?}");
        assert_eq!(around(Rect::new(0.0, 0.0, 390.0, 844.0), (390.0, 844.0)), Rect::new(0.0, 0.0, 390.0, 844.0));
        let p = around(Rect::new(0.0, 500.0, 1440.0, 3000.0), (1440.0, 4000.0));
        assert_eq!((p.y, p.w, p.h), (488.0, 1440.0, 1440.0));
    }
}
