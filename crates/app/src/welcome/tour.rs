// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The tour of the editor: once, on the first document after the questions. Pebble's cursor goes from place to
//! place and asks for a gesture; the person makes it for real, and Pebble says what it opened. Nothing is in the
//! shade and nothing is held: the document is theirs all along.
use super::{PEBBLE, cursor, msg, sample};
use crate::rail::{self, Panel};
use crate::{Kalka, t};
use kalka_doc::Id;
use kalka_edit::Tool;
use kalka_ui::theme::ACCENT;
use kalka_ui::{Color, Cx, Enter, Float, Ink, Key, Mods, Rect, Ui, bx, txt};
use std::cell::Cell;

/// What Pebble can point at.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Spot {
    /// The tool that draws frames.
    Frame,
    /// The first colour of what is picked.
    Fill,
    /// The button of a panel, in the rail.
    Rail(Panel),
}
/// A gesture to make.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Stop {
    Draw,
    Color,
    /// In a document that has something already, nothing is drawn: it is theirs.
    Pick,
    Open(Panel),
}
struct On {
    stops: Vec<Stop>,
    at: usize,
    /// The gesture was made: Pebble says what it is about.
    made: bool,
    /// How it was before the gesture: how many screens, the colour.
    before: (usize, String),
    /// The panel that was open when it began: it comes back at the end.
    was: Option<Panel>,
}
/// The tip of the cursor, and the corner of what it says.
type Places = ((f32, f32), (f32, f32));
#[derive(Default)]
pub struct State {
    on: Option<On>,
    /// The node pointed at, said in each frame by the one that draws it.
    node: Cell<Option<u64>>,
    /// Where Pebble went last, for as long as the next place is not known.
    last: Cell<Option<Places>>,
}
#[cfg(test)]
impl State {
    pub fn is_on(&self) -> bool {
        self.on.is_some()
    }
    pub fn is_made(&self) -> bool {
        self.on.as_ref().is_some_and(|o| o.made)
    }
}
#[derive(Clone, Copy, Debug)]
pub enum Msg {
    /// Pebble makes the gesture.
    Show,
    Next,
    Leave,
}

fn screens(k: &Kalka) -> usize {
    let e = &k.now().edit;
    e.doc.children(e.body()).count()
}
fn color(k: &Kalka) -> String {
    let e = &k.now().edit;
    e.picked().first().map_or(String::new(), |id| ["background", "background-color", "background-image"].map(|n| e.doc.style(*id, n)).join(" "))
}

impl Kalka {
    /// A document comes on screen.
    pub(crate) fn offer_tour(&mut self) {
        if !self.own.prefs.welcomed || self.own.prefs.toured || self.welcome.tour.on.is_some() {
            return;
        }
        let first: &[Stop] = if screens(self) == 0 { &[Stop::Draw, Stop::Color] } else { &[Stop::Pick] };
        let panels = [Panel::Code, Panel::Agent, Panel::Folder, Panel::History];
        // Someone without AI is not shown the agent, nor anyone a button they put away.
        let panels = panels.into_iter().filter(|p| (*p != Panel::Agent || self.has_ai()) && rail::is_shown(self, *p));
        let stops = first.iter().copied().chain(panels.map(Stop::Open)).collect();
        self.welcome.tour.on = Some(On { stops, at: 0, made: false, before: (screens(self), color(self)), was: self.panel })
    }
    /// The one that draws this spot tells where it is, when Pebble points at it.
    pub(crate) fn is_toured(&self, spot: Spot, node: u64) {
        let wanted = match self.welcome.tour.on.as_ref().map(|o| o.stops[o.at]) {
            Some(Stop::Draw) => Spot::Frame,
            Some(Stop::Color) => Spot::Fill,
            Some(Stop::Open(p)) => Spot::Rail(p),
            _ => return,
        };
        if wanted == spot {
            self.welcome.tour.node.set(Some(node))
        }
    }
}
/// It comes with another document.
pub fn put_off(k: &mut Kalka) {
    if let Some(on) = k.welcome.tour.on.take() {
        k.panel = on.was
    }
}

/// Before each frame: what the person did is seen in the document and the window themselves, whichever way they
/// did it.
pub(crate) fn follow(k: &mut Kalka) {
    if k.welcome.tour.on.is_none() || k.tabs.is_empty() || k.is_home() || k.site().is_some() || k.now().edit.is_busy() {
        return;
    }
    let (screens, color, picked, panel) = (screens(k), color(k), !k.now().edit.picked().is_empty(), k.panel);
    let Some(on) = k.welcome.tour.on.as_mut().filter(|o| !o.made) else { return };
    match on.stops[on.at] {
        Stop::Draw if screens > on.before.0 => next(k),
        Stop::Color if picked && color != on.before.1 => on.made = true,
        Stop::Pick if picked => next(k),
        Stop::Open(p) if panel == Some(p) => {
            on.made = true;
            if p == Panel::Agent {
                crate::settings::look_at_programs(k)
            }
        }
        _ => {}
    }
}
fn next(k: &mut Kalka) {
    let before = (screens(k), color(k));
    let Some(on) = &mut k.welcome.tour.on else { return };
    if on.at + 1 < on.stops.len() {
        (on.at, on.made, on.before) = (on.at + 1, false, before)
    } else {
        leave(k)
    }
}
fn leave(k: &mut Kalka) {
    put_off(k);
    k.own.prefs.set(|p| p.toured = true)
}

pub fn update(k: &mut Kalka, m: Msg, _: &mut Cx) {
    let Some(on) = &k.welcome.tour.on else { return };
    let stop = on.stops[on.at];
    match m {
        Msg::Next => next(k),
        Msg::Leave => leave(k),
        Msg::Show => match stop {
            Stop::Draw => draw(k),
            Stop::Color => {
                let e = &mut k.now_mut().edit;
                // What was drawn may not be picked any more.
                let id = e.picked().first().copied().or_else(|| e.doc.children(e.body()).last());
                if let Some(id) = id {
                    paint(&mut e.doc, id);
                    e.pick([id])
                }
            }
            Stop::Pick => {
                let e = &mut k.now_mut().edit;
                let first = e.doc.children(e.body()).next();
                e.pick(first)
            }
            Stop::Open(p) => k.panel = Some(p),
        },
    }
}
fn draw(k: &mut Kalka) {
    let page = k.now().edit.page;
    let e = &mut k.now_mut().edit;
    // In the middle of what is seen.
    let (w, h) = (e.view.0 / e.camera.zoom, e.view.1 / e.camera.zoom);
    let r = (e.camera.x + w * 0.3, e.camera.y + h * 0.25, w * 0.4, h * 0.5);
    let r = (r.0.round(), r.1.round(), r.2.round().max(100.0), r.3.round().max(100.0));
    e.doc.begin("Add a frame");
    let id = kalka_files::add_artboard(&mut e.doc, page, "Frame 1", r);
    e.doc.commit();
    e.pick([id]);
    e.tool = Tool::Move
}
fn paint(d: &mut kalka_doc::Doc, id: Id) {
    d.begin("Change the fill");
    d.set_style(id, "background-color", "#ffcf33");
    d.commit()
}

/// What Pebble asks, then what it says once that is done.
fn words(s: Stop, holds: bool) -> [&'static str; 2] {
    match s {
        Stop::Draw if holds => ["Now drag on the canvas.", ""],
        Stop::Draw => ["Let’s draw your first frame. Take this tool.", ""],
        Stop::Color => ["Now give it a color, right here.", "All about what you pick is in this panel: its size, its colors, its text, its effects."],
        Stop::Pick => ["Press something in your design.", ""],
        Stop::Open(Panel::Code) => ["Want to see something? Press here.", "What you draw is already real HTML and CSS, yours to read and to copy."],
        Stop::Open(Panel::Agent) => ["I live here. Come in!", "Tell me what you want, in your own words. I draw on the canvas, next to you."],
        Stop::Open(Panel::Folder) => ["And where is your work? Press here.", "Your design is a folder on your computer. It stays yours, with or without Kalka."],
        Stop::Open(_) => ["One last thing, here.", "Kalka keeps versions by itself while you work. You can always come back to one."],
    }
}

const WIDE: f32 = 324.0;
/// The room the window of a colour takes.
const PICKER: f32 = 264.0;
/// Pebble goes from one place to the next in this time.
const GOES: f32 = 0.5;
/// The gesture on the canvas is shown again after this long, and takes this long.
const EVERY: f32 = 3.4;
const DRAGS: f32 = 1.2;

/// Drawn after the editor, over it.
pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let node = k.welcome.tour.node.take();
    // It is about a design: in Build it waits.
    let Some(on) = k.welcome.tour.on.as_ref().filter(|_| k.site().is_none() && k.is_ahead()) else { return };
    let (stop, e) = (on.stops[on.at], &k.now().edit);
    let target = node.and_then(|id| ui.was_at(id));
    if let Some(id) = node {
        ui.watch(id);
        if target.is_none() {
            // It is known once a frame was drawn with it.
            ui.again_in(0.0)
        }
    }
    let window = ui.window();
    let room = sample::room(k, window);
    let holds = stop == Stop::Draw && e.tool == Tool::Frame;
    let me = ui.id_of("bubble");
    ui.watch(me);
    let high = ui.was_at(me).map_or(110.0, |b| b.h);

    // Where the frame would go, when that is what is shown.
    let ghost = Rect::new(room.x + room.w * 0.32, room.y + room.h * 0.36, room.w * 0.36, room.h * 0.36);
    let middle = (room.x + room.w / 2.0 - 40.0, room.y + room.h * 0.42);
    let under = |p: (f32, f32)| (p, (p.0 + 14.0, p.1 + 22.0));
    let (tip, says) = match (stop, target) {
        _ if holds => ((ghost.x, ghost.y), (ghost.x, ghost.y - high - 18.0)),
        (Stop::Draw, Some(r)) => {
            let c = r.center();
            // The tools may stand on any side of the window.
            let y = if c.1 > window.1 / 2.0 { r.y - high - 18.0 } else { r.bottom() + 26.0 };
            (c, (c.0 - 24.0, y))
        }
        // The colours open where it would be: it is beside them then.
        (Stop::Color, Some(r)) => ((r.x + 13.0, r.y + 16.0), (r.x - WIDE - 40.0 - if k.pop.is_some() { PICKER } else { 0.0 }, r.y - 12.0)),
        (Stop::Open(_), Some(r)) if !on.made => under((r.right() - 9.0, r.center().1)),
        // Beside what was opened, pointing at it.
        (Stop::Open(_), _) if on.made && k.panel.is_some() => under((room.x + 14.0, room.y + room.h * 0.3)),
        (Stop::Pick, _) => under(middle),
        _ => k.welcome.tour.last.get().unwrap_or(under(middle)),
    };
    k.welcome.tour.last.set(Some((tip, says)));
    let says = (says.0.clamp(12.0, (window.0 - WIDE - 12.0).max(12.0)), says.1.clamp(12.0, (window.1 - high - 12.0).max(12.0)));
    let mut ease = |key, to| ui.ease(("tour", key), to, GOES);
    let tip = (ease(0, tip.0), ease(1, tip.1));
    let says = (ease(2, says.0), ease(3, says.1));
    // A hand that is at work needs no words.
    let there = ui.ease("tour-there", if e.is_busy() { 0.0 } else { 1.0 }, 0.16);

    let turn = holds.then(|| ui.since(("tour-drag", on.at))).flatten().map(|s| (s - GOES).max(0.0) % EVERY);
    if holds && turn.is_some() {
        ui.again_in(0.0)
    }
    let ring = target.filter(|_| !on.made && !holds);
    // Without AI the tour is not led by the agent.
    let ground = if k.has_ai() { PEBBLE } else { ACCENT };
    ui.paint("tour-hand", bx().fill().float(Float::Middle).level(10), move |p, _| {
        let ink = ground.fade(there);
        if let Some(r) = ring {
            p.scene.rounded(r.grown(2.0), [10.0; 4], Color::CLEAR, 2.0, ink.of(p.light))
        }
        let mut at = tip;
        if holds {
            // At rest it is shown drawn.
            let time = turn.unwrap_or(DRAGS);
            let part = 1.0 - (1.0 - (time / DRAGS).min(1.0)).powi(3);
            let gone = ((time - EVERY + 0.5) / 0.3).clamp(0.0, 1.0);
            let ink = ink.fade(1.0 - gone);
            let r = Rect::new(tip.0, tip.1, ghost.w * part, ghost.h * part);
            p.scene.rounded(r, [2.0; 4], ink.fade(0.12).of(p.light), 1.5, ink.of(p.light));
            at = (r.right(), r.bottom());
            return cursor(p, at, ink, "", true, 1.3);
        }
        cursor(p, at, ink, "", true, 1.3)
    });
    if there < 0.05 {
        return;
    }
    let [ask, about] = words(stop, holds);
    let last = on.at + 1 == on.stops.len();
    let look = bx().w(WIDE).round(16.0).pads(16.0, 14.0, 12.0, 12.0).gap(12.0).bg(ground).shadow(8.0, 28.0, 0.28);
    let bubble = ui.col("bubble", look.float(Float::Window(says.0, says.1)).level(11).enter(Enter::Pop), |ui| {
        ui.text(t(if on.made { about } else { ask }), txt(15.0).medium().color(Ink::WHITE).line(21.0).wrap().fill());
        ui.row("foot", bx().fill_w().h(30.0).mid().gap(6.0), |ui| {
            ui.row("dots", bx().mid().gap(4.0), |ui| {
                for i in 0..on.stops.len() {
                    let now = i == on.at;
                    ui.rect(("dot", i), bx().size(if now { 14.0 } else { 5.0 }, 5.0).round(2.5).bg(Ink::WHITE.fade(if i <= on.at { 0.95 } else { 0.4 })));
                }
            });
            ui.push();
            if !(last && on.made) {
                button(ui, ground, "leave", "Skip tour", false, Msg::Leave)
            }
            match on.made {
                true => button(ui, ground, "next", if last { "Done" } else { "Next" }, true, Msg::Next),
                false => button(ui, ground, "show", "Show me", true, Msg::Show),
            }
        });
    });
    // The key first closes what is open, and lets go of a tool.
    if k.pop.is_none() && e.tool != Tool::Frame {
        bubble.on_key(Key::Esc, Mods::NONE, msg(super::Msg::Tour(Msg::Leave)));
    }
}
/// On this ground, the buttons are white.
fn button(ui: &mut Ui<'_, crate::Msg>, ground: Ink, key: &'static str, words: &'static str, strong: bool, m: Msg) {
    let b = bx().h(30.0).center().round(8.0).pad_xy(if strong { 12.0 } else { 8.0 }, 0.0);
    ui.row(key, if strong { b.bg(Ink::WHITE).hover(Ink::WHITE.fade(0.88)) } else { b.hover(Ink::WHITE.fade(0.14)) }, |ui| {
        ui.text(t(words), txt(13.0).medium().color(if strong { ground } else { Ink::WHITE }));
    })
    .on_click(msg(super::Msg::Tour(m)));
}
