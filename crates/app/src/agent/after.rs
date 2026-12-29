// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the app does with the screens an agent has just finished, when the settings ask for it: links between
//! them, and copies for a tablet and a phone. No model is asked, and "Undo changes" takes it back with the
//! rest.
use super::chat::{Did, Part, Step};
use crate::files::Files;
use crate::{Kalka, Tab};
use kalka_canvas::{STACK, Shot};
use kalka_doc::{Doc, Id};
use kalka_edit::{Device, Fit, Fitted, Sight, wants_versions};
use kalka_gfx::Rect;
use kalka_proto::Reaction;
use kalka_proto::links::{add_flow, flows, id_of};
use kalka_proto::{guess, model};
use std::collections::HashMap;
use std::sync::{Arc, Weak};
use std::sync::mpsc::{Receiver, TryRecvError, channel};

/// The names these have among the steps of an answer.
pub(super) const LINKS: &str = "link_screens";
pub(super) const WIDTHS: &str = "add_widths";

/// Frames smaller than this are for a phone or a tablet: the agent thought of them itself.
const SMALL: f32 = 900.0;

/// Small versions the person asked for.
pub(super) struct Asked {
    files: Weak<Files>,
    fits: Fits,
    /// The one size asked for, to go to.
    one: Option<Device>,
}
pub(super) type Fits = Receiver<Vec<Fitted>>;
/// What is done aside for the new frames, one thing after the other.
pub(super) enum After {
    /// Where their layers are, for the links.
    Laid(Vec<Id>, Receiver<HashMap<Id, Rect>>),
    /// The small versions of the wide ones, whose names these are.
    Fitted(Vec<String>, Fits),
}

pub(super) fn all_boards(d: &Doc) -> impl Iterator<Item = Id> + '_ {
    d.pages().iter().filter(|p| !p.internal).flat_map(|p| d.layers(p.body))
}
/// The frames there are when an answer begins.
pub(super) fn before(k: &mut Kalka, i: usize) {
    let c = &mut k.agents.chats[i];
    let Some(tab) = k.tabs.iter().find(|t| c.is_of(t)) else { return };
    c.worker.made();
    (c.had, c.after) = (all_boards(&tab.edit.doc).collect(), None)
}
/// An answer ended well: its new frames are laid out on a thread, seen or not, then worked on.
pub(super) fn ended(k: &mut Kalka, i: usize) {
    let wake = k.waker();
    let is_wanted = k.own.prefs.add_links || k.own.prefs.add_small_screens;
    let c = &mut k.agents.chats[i];
    // A site made elsewhere has its own links, and its own look on a phone.
    let Some(tab) = k.tabs.iter().find(|t| c.is_of(t)).filter(|t| t.site.is_none()) else { return };
    let d = &tab.edit.doc;
    let had = std::mem::take(&mut c.had);
    let new: Vec<Id> = c.worker.made().into_iter().filter(|b| d.has(*b) && d.is_artboard(*b) && !had.contains(b)).collect();
    if new.is_empty() || !is_wanted {
        return;
    }
    let load = kalka_agent::Desk::load(tab);
    let shots: Vec<(Id, (f32, f32), Shot)> = new.iter().map(|b| (*b, d.place(*b), Shot::at(d, *b, load.clone()))).collect();
    let (tell, rects) = channel();
    let work = move || {
        let mut all = HashMap::new();
        for (_, (x, y), s) in shots {
            for l in s.open().seen() {
                let r = l.rect.moved(x, y);
                all.entry(l.id).and_modify(|o: &mut Rect| *o = o.around(&r)).or_insert(r);
            }
        }
        let _ = tell.send(all);
        wake()
    };
    // The engine is young: should it fail on a frame, these simply stay as they are.
    if kalka_here::thread::Builder::new().name("after".into()).stack_size(STACK).spawn(work).is_ok() {
        c.after = Some(After::Laid(new, rects))
    }
}
pub(super) fn follow(k: &mut Kalka) {
    follow_hand(k);
    for i in 0..k.agents.chats.len() {
        let c = &k.agents.chats[i];
        if c.after.is_none() || c.is_busy() || k.tabs.iter().find(|t| c.is_of(t)).is_none_or(|t| t.edit.doc.is_editing()) {
            continue;
        }
        let gone = |e| matches!(e, TryRecvError::Disconnected);
        let Some(a) = k.agents.chats[i].after.take() else { continue };
        match a {
            After::Laid(new, r) => match r.try_recv() {
                Ok(rects) => laid(k, i, new, rects),
                Err(e) if gone(e) => {}
                Err(_) => k.agents.chats[i].after = Some(After::Laid(new, r)),
            },
            After::Fitted(names, r) => match r.try_recv() {
                Ok(all) => fitted(k, i, names, &all),
                Err(e) if gone(e) => {}
                Err(_) => k.agents.chats[i].after = Some(After::Fitted(names, r)),
            },
        }
    }
}
/// The new frames are laid out: links, then the small versions begin.
fn laid(k: &mut Kalka, i: usize, mut new: Vec<Id>, mut rects: HashMap<Id, Rect>) {
    let (links, widths) = (k.own.prefs.add_links, k.own.prefs.add_small_screens);
    let c = &mut k.agents.chats[i];
    let Some(tab) = k.tabs.iter_mut().find(|t| c.is_of(t)) else { return };
    let d = &tab.edit.doc;
    new.retain(|b| d.has(*b) && d.is_artboard(*b));
    // The frames that were there before are on the canvas.
    if let Some(c) = &tab.canvas {
        for (b, r) in c.boards().filter(|b| !new.contains(&b.0)) {
            rects.insert(b, r);
            rects.extend(c.layers(b).iter().map(|l| (l.id, l.rect.moved(r.x, r.y))))
        }
    }
    let n = if links { suggested(d, &new, &rects) } else { vec![] };
    if !n.is_empty() {
        c.worker.add(tab, |t| {
            t.edit.doc.begin("Link screens");
            link(&mut t.edit.doc, &n);
            t.edit.doc.commit()
        });
        told(k, i, LINKS, n.len().to_string())
    }
    let c = &k.agents.chats[i];
    let Some(tab) = k.tabs.iter().find(|t| c.is_of(t)) else { return };
    let only_wide = new.iter().all(|b| rects.get(b).is_none_or(|r| r.w >= SMALL));
    let wide: Vec<Id> = new.iter().copied().filter(|b| wants_versions(&tab.edit.doc, *b)).collect();
    if widths && only_wide && !wide.is_empty() {
        let names = wide.iter().map(|b| tab.edit.doc.layer_name(*b)).collect();
        let files = tab.files.clone();
        k.agents.chats[i].after = fit(k, &files, &wide, &Device::ALL).map(|r| After::Fitted(names, r))
    }
}
/// Makes the small versions of these frames, aside.
pub(super) fn fit(k: &mut Kalka, files: &Arc<Files>, wide: &[Id], devices: &'static [Device]) -> Option<Fits> {
    let load = kalka_agent::Desk::load(k.tabs.iter().find(|t| Arc::ptr_eq(&t.files, files))?);
    let mut fits = vec![];
    // It gives names to layers, which is no step.
    k.beside(Arc::as_ptr(files), |d| fits.extend(wide.iter().filter_map(|b| Fit::new(d, *b, devices, load.clone()))));
    k.apart_deep(move || fits.into_iter().map(Fit::run).collect())
}
fn picked(k: &Kalka) -> Vec<Id> {
    let e = &k.now().edit;
    e.picked().iter().copied().filter(|b| wants_versions(&e.doc, *b)).collect()
}
pub(crate) fn can(k: &Kalka) -> bool {
    !picked(k).is_empty()
}
/// The person asks for them.
pub(crate) fn by_hand(k: &mut Kalka) {
    let (wide, files) = (picked(k), k.now().files.clone());
    if let Some(fits) = fit(k, &files, &wide, &Device::ALL) {
        k.agents.fits.push(Asked { files: Arc::downgrade(&files), fits, one: None })
    }
}
/// The person goes to a size this screen does not have yet: it is made, then shown.
pub(crate) fn one(k: &mut Kalka, first: Id, device: Device) {
    if making(k).is_some() {
        return;
    }
    let files = k.now().files.clone();
    let i = device as usize;
    if let Some(fits) = fit(k, &files, &[first], &Device::ALL[i..=i]) {
        k.agents.fits.push(Asked { files: Arc::downgrade(&files), fits, one: Some(device) })
    }
}
/// The size being made in the document on screen, for who asked to go there.
pub(crate) fn making(k: &Kalka) -> Option<Device> {
    let files = Arc::downgrade(&k.now().files);
    k.agents.fits.iter().filter(|a| a.files.ptr_eq(&files)).find_map(|a| a.one)
}
fn follow_hand(k: &mut Kalka) {
    let mut left = vec![];
    for a in std::mem::take(&mut k.agents.fits) {
        let shown = k.tabs.get(k.tab).is_some_and(|t| std::ptr::eq(Arc::as_ptr(&t.files), a.files.as_ptr()));
        let Some(tab) = k.tabs.iter_mut().find(|t| std::ptr::eq(Arc::as_ptr(&t.files), a.files.as_ptr())) else { continue };
        if tab.edit.doc.is_editing() {
            left.push(a);
            continue;
        }
        match a.fits.try_recv() {
            Ok(all) => {
                let mut made = vec![];
                for f in &all {
                    let there = Boards::of(tab);
                    made.extend(tab.edit.add_versions(&there, f))
                }
                if let (Some(_), Some(new)) = (a.one, made.first()) {
                    // Unless the person went on with something else meanwhile.
                    let d = &tab.edit.doc;
                    if shown && tab.edit.one().is_some_and(|i| kalka_widths::first_screen(d, i) == kalka_widths::first_screen(d, *new)) {
                        crate::design::go_to_screen(k, *new)
                    }
                } else if !made.is_empty() {
                    kalka_agent::Desk::show(tab, &made);
                    tab.edit.pick(made)
                }
            }
            Err(TryRecvError::Empty) => left.push(a),
            Err(TryRecvError::Disconnected) => {}
        }
    }
    k.agents.fits = left
}
fn fitted(k: &mut Kalka, i: usize, names: Vec<String>, all: &[Fitted]) {
    let c = &mut k.agents.chats[i];
    let Some(tab) = k.tabs.iter_mut().find(|t| c.is_of(t)) else { return };
    let mut any = false;
    for f in all {
        let there = Boards::of(tab);
        c.worker.add(tab, |t| any |= !t.edit.add_versions(&there, f).is_empty())
    }
    if any {
        told(k, i, WIDTHS, names.join(", "))
    }
}
/// Says it in the answer, which then takes it back with the rest.
fn told(k: &mut Kalka, i: usize, tool: &str, on: String) {
    let c = &mut k.agents.chats[i];
    let steps = c.worker.steps();
    if let Some(t) = c.turns.iter_mut().rev().find(|t| !t.waits) {
        t.steps.1 = steps;
        t.parts.push(Part::Step(Step { call: String::new(), tool: tool.into(), on, state: Did::Done }))
    }
    c.changed = true;
    if let Some(tab) = k.tabs.iter_mut().find(|t| c.is_of(t)) {
        tab.edit.tidy()
    }
}

/// Where the frames of the page are, those the canvas has not opened yet too.
pub(crate) struct Boards(Vec<(Id, Rect)>);
impl Boards {
    pub fn of(t: &Tab) -> Boards {
        let d = &t.edit.doc;
        let seen: HashMap<Id, Rect> = t.canvas.iter().flat_map(|c| c.boards()).collect();
        let one = |b: Id| {
            let size = |n, other| kalka_doc::px(d.style(b, n)).unwrap_or(other);
            let ((x, y), w) = (d.place(b), size("width", 1440.0));
            // One that grows with what it holds is taller than wide, more so when it is narrow.
            let r = Rect::new(x, y, w, size("height", if w < SMALL { 3000.0 } else { 1200.0 }));
            (b, seen.get(&b).copied().filter(|s| s.h > 0.0 && (s.x, s.y) == (x, y)).unwrap_or(r))
        };
        Boards(all_boards(d).filter(|b| d.is_artboard(*b)).map(one).collect())
    }
}
impl Boards {
    pub fn rect_of_board(&self, id: Id) -> Option<Rect> {
        self.0.iter().find(|b| b.0 == id).map(|b| b.1)
    }
}
impl Sight for Boards {
    fn rect_of(&self, _: &Doc, id: Id) -> Option<Rect> {
        self.rect_of_board(id)
    }
    fn hits(&self, _: f32, _: f32, _: f32) -> Vec<Id> {
        vec![]
    }
    fn boards(&self) -> Vec<(Id, Rect)> {
        self.0.clone()
    }
    fn layers_of(&self, _: Id) -> Vec<(Id, Rect)> {
        vec![]
    }
}

/// The links that begin or end in one of these frames.
fn suggested(d: &Doc, new: &[Id], rects: &HashMap<Id, Rect>) -> Vec<(Id, Id)> {
    let mut pages: Vec<usize> = new.iter().filter_map(|b| d.page_of(*b)).collect();
    pages.sort_unstable();
    pages.dedup();
    let size = |id: Id| rects.get(&id).map(|r| (r.w, r.h));
    pages.into_iter().flat_map(|p| guess::suggested(d, p, &size)).filter(|(from, to)| new.contains(to) || d.artboard_of(*from).is_some_and(|b| new.contains(&b))).collect()
}
fn link(d: &mut Doc, all: &[(Id, Id)]) {
    for (from, to) in all {
        let to = id_of(d, *to);
        model::write(d, *from, &[Reaction::to(&to)])
    }
    // A prototype starts somewhere.
    if let Some(p) = all.first().and_then(|l| d.page_of(l.0))
        && flows(d, p).is_empty()
        && let Some(s) = guess::first_screen(d, p)
    {
        add_flow(d, p, s)
    }
}
