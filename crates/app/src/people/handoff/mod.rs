// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a design tells its developers: notes and measures on layers, where frames stand, links to what is
//! beside the design. The document's part is `kalka_notes`.
//!
//! - `section`: all of it for the selected layer, over its code.
//! - `marks`: the same on the canvas.
//! - `lists`: the side of the comments panel for developers.
//! - `categories`: those a document adds to its notes.
//! - `plan`: what a page is made of, as developers read it; `prepare`: the window that gives it to them.
mod categories;
mod lists;
mod marks;
mod pins;
mod auto;
mod plan;
mod prepare;
mod section;

use crate::{Kalka, Panel, person, t};
use kalka_doc::{Change, Cursor, Doc, Id, name};
use kalka_notes::develop::{self, Category, Measure, Note, Span};
use kalka_notes::links::{self, Link};
use kalka_notes::{Anchor, Author, Message, Review, Status, Thread};
use kalka_ui::theme::*;
use kalka_ui::{Key, Mods, Press, Ui, bx};
use std::cell::RefCell;
use std::collections::HashMap;

pub use marks::{paint, view};
pub(super) use lists::view as lists;
pub(crate) use pins::pin_value;
pub use prepare::woken;
pub use section::view as section;

/// The brown of what changed since it was ready.
const CHANGED: Ink = Ink::same(0xb7791fff);
const READY: Ink = Ink::same(0x2f9e5bff);
const DONE: Ink = Ink::same(0x6b6b70ff);
const MEASURE: Ink = Ink::same(0xe5484dff);

/// What a menu or a window of this is about. Notes are named by their place among those of the layer.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Pop {
    Status,
    Category(usize),
    Pin(usize),
}
/// What takes the place of the code for a while, in its panel.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Aside {
    /// The categories of the document, for the note they were asked from.
    Categories,
    /// What developers get of the page.
    Prepare,
    /// What the agent does with a ready frame.
    Automations,
}

#[derive(Default)]
pub struct State {
    /// Nothing of this is on the canvas.
    hidden: bool,
    folded: bool,
    /// The note that takes the keyboard.
    writing: Option<String>,
    /// The fields are others each time the app changes their words.
    turn: u32,
    /// The link being typed, the one of the layer it replaces, and which layer that is.
    url: String,
    name: String,
    editing: Option<usize>,
    wrong: bool,
    of: Option<Id>,
    /// The comments panel lists what is for developers.
    pub(super) listing: bool,
    filter: Option<Status>,
    /// The note the categories were opened from, a new one's name, and the one whose colour is chosen.
    managing: String,
    fresh: String,
    coloring: Option<usize>,
    /// How far each document was followed.
    seen: HashMap<u64, Cursor>,
    pack: prepare::State,
    /// And the document it is about, and the panel it was opened from.
    aside: Option<(Aside, u64, Option<Panel>)>,
    /// The team's own instruction, as it is typed.
    own: String,
    /// How far what is on the canvas has come in sight, by the id of its thread, or of the layer of a review.
    comes: RefCell<HashMap<String, f32>>,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Fold,
    Marks,
    /// A new note on the selected layer.
    Annotate,
    /// To a note, in the panel.
    Show(String),
    /// Keeps the measure of the selection.
    Measure,
    Written(String, String),
    Delete(String),
    Category(String, String),
    Pin(String, &'static str, bool),
    Status(Id, Option<Status>),
    Url(String),
    Name(String),
    Save,
    Edit(usize),
    Remove(usize),
    Forget,
    Visit(String),
    List,
    Filter(Option<Status>),
    /// To a layer, by its lasting id.
    Go(String),
    Manage(String),
    Rename(usize, String),
    Coloring(Option<usize>),
    Color(usize, &'static str),
    Drop(usize),
    Fresh(String),
    Add,
    /// The page beside the design, or as an archive.
    Beside,
    Zip,
    /// As a pull request: made ready, sent, or given up.
    Offer,
    Send,
    Withdraw,
    /// What the agent does once a frame is ready.
    Auto(auto::Msg),
    /// Back to the code.
    Back,
}

fn msg(m: Msg) -> crate::Msg {
    super::msg(super::Msg::Hand(m))
}
fn is_note(t: &Thread) -> bool {
    t.note.is_some()
}

/// Where a measure runs on the canvas. `None` once one of its layers is gone or on another page.
pub(crate) fn span_of(tab: &crate::Tab, t: &Thread) -> Option<Span> {
    let m = t.measure.as_ref()?;
    let rect = |id: &str| tab.canvas.as_ref()?.rect_of(&tab.edit.doc, tab.edit.doc.by_kalka_id(id)?);
    Some(m.span(&rect(&t.at.layer)?, &rect(&m.to)?))
}

impl Kalka {
    /// The notes of a layer, or its measures.
    fn told_on(&self, layer: Id, notes: bool) -> Vec<&Thread> {
        let id = self.now().edit.doc.attr(layer, name::KALKA_ID);
        self.people.threads.iter().filter(|t| !id.is_empty() && t.at.layer == id && if notes { is_note(t) } else { t.measure.is_some() }).collect()
    }
    /// The frame or section around the whole selection that can be given to developers, and whether it is.
    pub(crate) fn given_developers(&self) -> Option<(Id, bool)> {
        let e = &self.now().edit;
        let mut all = e.picked().iter().map(|p| kalka_notes::status_targets(&e.doc, *p).next());
        let at = all.next()??;
        let ready = || kalka_notes::review_of(&e.doc, e.doc.attr(at, name::KALKA_ID)).is_some_and(|r| r.status == Status::Ready);
        all.all(|x| x == Some(at)).then(|| (at, ready()))
    }
    pub(crate) fn give_developers(&mut self, ready: bool) {
        if let Some((id, _)) = self.given_developers() {
            update(self, Msg::Status(id, ready.then_some(Status::Ready)))
        }
    }
    /// Leaves the panel to the code.
    pub(crate) fn fold_handoff(&mut self) {
        self.people.hand.folded = true
    }
    pub(crate) fn open_automations(&mut self) {
        update(self, Msg::Auto(auto::Msg::Open))
    }
    pub(crate) fn annotate(&mut self) {
        update(self, Msg::Annotate)
    }
    fn tell(&mut self, on: Id, note: Option<Note>, measure: Option<Measure>) -> String {
        let by = Author { name: self.my_name(), ..Author::default() };
        let words = Message::new(person::fresh().0, by, "", super::clock());
        let id = person::fresh().0;
        let e = &mut self.now_mut().edit;
        let at = Anchor { page: e.doc.pages()[e.page].id.clone(), layer: e.doc.lasting_id(on), x: 0.0, y: 0.0 };
        develop::add(&mut e.doc, id.clone(), at, words, note, measure);
        self.people.hand.hidden = false;
        self.read_threads();
        id
    }
    fn open_beside(&mut self, to: Aside) {
        // Another one, from the first: it goes back to where that came from.
        let from = self.people.hand.aside.filter(|_| self.aside().is_some()).map_or(self.panel, |a| a.2);
        self.people.hand.aside = Some((to, self.now().care.id, from));
        (self.pop, self.bare, self.panel) = (None, false, Some(Panel::Code))
    }
    /// Whether there was one in sight to leave.
    pub(crate) fn leave_beside(&mut self) -> bool {
        let there = self.aside().is_some() && self.panel == Some(Panel::Code) && !self.bare;
        if there {
            self.panel = self.people.hand.aside.take().and_then(|a| a.2)
        }
        there
    }
    fn aside(&self) -> Option<Aside> {
        self.people.hand.aside.filter(|a| !self.is_home() && a.1 == self.now().care.id).map(|a| a.0)
    }
    /// The Code panel, on a note.
    fn write_note(&mut self, id: String) {
        self.bare = false;
        self.panel = Some(Panel::Code);
        let s = &mut self.people.hand;
        s.aside = None;
        s.folded = false;
        s.writing = Some(id);
        s.turn += 1
    }
    fn change_note(&mut self, id: &str, f: impl FnOnce(&mut Thread)) {
        develop::change(&mut self.now_mut().edit.doc, id, f);
        self.read_threads()
    }
    fn change_links(&mut self, f: impl FnOnce(&mut Vec<Link>)) {
        let e = &mut self.now_mut().edit;
        let Some(on) = e.one() else { return };
        let mut all = links::read(&e.doc, on);
        f(&mut all);
        links::write(&mut e.doc, on, &all);
        self.people.hand.forget();
        self.skip_changes()
    }
    fn change_categories(&mut self, label: &str, f: impl FnOnce(&mut Vec<Category>)) {
        let d = &mut self.now_mut().edit.doc;
        let was = develop::categories(d);
        let mut all = was.clone();
        f(&mut all);
        if all != was {
            develop::put_categories(d, label, &all);
            self.read_threads()
        }
    }
    /// What was just done for developers is no change of the design.
    fn skip_changes(&mut self) {
        let tab = self.now();
        let (id, at) = (tab.care.id, tab.edit.doc.cursor());
        self.people.hand.seen.insert(id, at);
    }
    /// To a layer wherever it is, in the middle of the canvas.
    fn go_to_layer(&mut self, id: &str) {
        let tab = self.now_mut();
        let Some(l) = tab.edit.doc.by_kalka_id(id) else { return };
        let Some(p) = tab.edit.doc.page_of(l) else { return };
        if p != tab.edit.page {
            tab.show_page(p)
        }
        tab.edit.pick([l]);
        self.people.going = Some(Anchor { page: self.now().edit.doc.pages()[p].id.clone(), layer: id.into(), x: 0.0, y: 0.0 })
    }
    /// What the category of a note is called, and its colour.
    fn category(&self, id: &str) -> (String, Option<Ink>) {
        let preset = develop::PRESETS.iter().position(|p| p.0 == id);
        if let Some(i) = preset {
            let ink = [Ink::same(0x9747ffff), ACCENT, READY, CHANGED, MEASURE][i];
            return (crate::t(develop::PRESETS[i].1).into(), Some(ink));
        }
        match develop::categories(&self.now().edit.doc).into_iter().find(|c| c.id == id) {
            Some(c) => (called(&c), Some(ink_of(&c))),
            None => (crate::t("No category").into(), None),
        }
    }
}
fn called(c: &Category) -> String {
    if c.label.trim().is_empty() { crate::t("Untitled category").into() } else { c.label.clone() }
}
fn ink_of(c: &Category) -> Ink {
    Ink::same(c.ink() << 8 | 0xff)
}

impl State {
    fn forget(&mut self) {
        (self.url, self.name, self.editing, self.wrong) = Default::default();
        self.turn += 1
    }
}

/// Before each frame: what was typed for a layer is not for the next, and frames that were ready are to
/// look at again once something in them changed.
pub fn follow(k: &mut Kalka) {
    let one = k.now().edit.one();
    let s = &mut k.people.hand;
    if s.of != one {
        s.of = one;
        s.forget()
    }
    s.seen.retain(|id, _| k.tabs.iter().any(|t| t.care.id == *id));
    for t in &mut k.tabs {
        let d = &mut t.edit.doc;
        if d.is_editing() {
            continue;
        }
        let was = s.seen.get(&t.care.id).copied();
        if was == Some(d.cursor()) {
            continue;
        }
        if let Some(was) = was {
            let hit: Vec<Id> = d.changes_since(was).iter().filter_map(|c| changed(d, c)).collect();
            kalka_notes::mark_changed(d, hit)
        }
        s.seen.insert(t.care.id, d.cursor());
    }
}
/// The node whose frame looks otherwise.
fn changed(d: &Doc, c: &Change) -> Option<Id> {
    let id = match *c {
        // An id is given so that something can hold on to the layer.
        Change::Attr(n, name) if name != name::KALKA_ID => n,
        Change::Text(n) => n,
        Change::Inserted { parent, .. } | Change::Removed { parent, .. } => parent,
        _ => return None,
    };
    d.has(id).then_some(id)
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Fold => k.people.hand.folded ^= true,
        Msg::Marks => k.people.hand.hidden ^= true,
        Msg::Annotate => {
            if let Some(on) = k.now().edit.picked().first().copied() {
                k.now_mut().edit.pick([on]);
                let id = k.tell(on, Some(Note::default()), None);
                k.write_note(id)
            }
        }
        Msg::Show(id) => {
            let Some(layer) = k.people.thread(&id).map(|t| t.at.layer.clone()) else { return };
            let e = &mut k.now_mut().edit;
            match e.doc.by_kalka_id(&layer) {
                Some(l) if e.doc.page_of(l) == Some(e.page) => e.pick([l]),
                _ => k.go_to_layer(&layer),
            }
            k.write_note(id)
        }
        Msg::Measure => {
            let picked = k.now().edit.picked().to_vec();
            let (Some(from), to) = (picked.first().copied(), picked.get(1).copied()) else { return };
            let tab = k.now_mut();
            let id = tab.edit.doc.lasting_id(to.unwrap_or(from));
            let rect = |l| tab.canvas.as_ref()?.rect_of(&tab.edit.doc, l);
            let m = match to.and_then(|to| Some((rect(from)?, rect(to)?))) {
                Some((a, b)) => Measure::between(id, &a, &b),
                // Across the layer itself.
                None => Measure { to: id, side: develop::Side::Left, same: false },
            };
            k.tell(from, None, Some(m));
        }
        Msg::Written(id, words) => {
            let words = words.trim().to_string();
            if k.people.thread(&id).is_some_and(|t| t.messages[0].text != words) {
                k.change_note(&id, |t| t.messages[0].text = words)
            }
        }
        Msg::Delete(id) => {
            develop::delete(&mut k.now_mut().edit.doc, &id);
            k.read_threads()
        }
        Msg::Category(id, to) => {
            k.pop = None;
            k.change_note(&id, |t| t.note.iter_mut().for_each(|n| n.category = to.clone()))
        }
        Msg::Pin(id, name, on) => {
            k.pop = None;
            k.change_note(&id, |t| {
                let Some(n) = &mut t.note else { return };
                n.pins.retain(|p| p != name);
                if on {
                    n.pins.push(name.into())
                }
            })
        }
        Msg::Status(on, to) => {
            k.pop = None;
            let me = k.my_name();
            let d = &mut k.now_mut().edit.doc;
            let id = d.lasting_id(on);
            let was = kalka_notes::review_of(d, &id).map(|r| r.status);
            kalka_notes::set_status(d, &id, to, &me, super::clock());
            if to == Some(Status::Ready) && was != to {
                crate::agent::ready::run(k, on);
                crate::agent::autos::ready(k, on)
            }
        }
        Msg::Url(s) => (k.people.hand.url, k.people.hand.wrong) = (s, false),
        Msg::Name(s) => k.people.hand.name = s,
        Msg::Save => {
            let s = &mut k.people.hand;
            let url = s.url.trim().to_string();
            if url.is_empty() {
                return;
            }
            if !links::is_address(&url) {
                return s.wrong = true;
            }
            let (new, at) = (Link { name: s.name.trim().into(), url }, s.editing);
            k.change_links(|all| match at.filter(|i| *i < all.len()) {
                Some(i) => all[i] = new,
                None => all.push(new),
            })
        }
        Msg::Edit(i) => {
            let e = &k.now().edit;
            let Some(l) = e.one().and_then(|on| links::read(&e.doc, on).into_iter().nth(i)) else { return };
            let s = &mut k.people.hand;
            s.forget();
            (s.url, s.name, s.editing) = (l.url, l.name, Some(i))
        }
        Msg::Remove(i) => k.change_links(|all| {
            if i < all.len() {
                all.remove(i);
            }
        }),
        Msg::Forget => k.people.hand.forget(),
        Msg::Visit(url) => {
            if links::is_address(&url) {
                (k.browse)(&url);
            }
        }
        Msg::List => k.people.hand.listing ^= true,
        Msg::Filter(f) => k.people.hand.filter = f,
        Msg::Go(id) => k.go_to_layer(&id),
        Msg::Manage(id) => {
            let s = &mut k.people.hand;
            s.managing = id;
            s.fresh.clear();
            s.coloring = None;
            s.turn += 1;
            k.open_beside(Aside::Categories)
        }
        Msg::Rename(i, words) => k.change_categories("Edit annotation category", |all| all[i].label = words.trim().into()),
        Msg::Coloring(i) => k.people.hand.coloring = i,
        Msg::Color(i, to) => {
            k.people.hand.coloring = None;
            k.change_categories("Edit annotation category", |all| all[i].color = to.into())
        }
        Msg::Drop(i) => k.change_categories("Delete annotation category", |all| {
            all.remove(i);
        }),
        Msg::Beside | Msg::Zip => k.pack(matches!(m, Msg::Beside)),
        Msg::Offer => k.offer(),
        Msg::Send => k.send_offer(),
        Msg::Withdraw => k.withdraw_offer(),
        Msg::Auto(m) => auto::update(k, m),
        Msg::Back => _ = k.leave_beside(),
        Msg::Fresh(s) => k.people.hand.fresh = s,
        Msg::Add => {
            let s = &mut k.people.hand;
            let label = std::mem::take(&mut s.fresh).trim().to_string();
            s.turn += 1;
            if label.is_empty() {
                return;
            }
            let (id, note) = (format!("category-{}", person::fresh().0), s.managing.clone());
            k.change_categories("Add annotation category", |all| {
                let color = develop::free_color(all).into();
                all.push(Category { id: id.clone(), label, color })
            });
            k.change_note(&note, |t| t.note.iter_mut().for_each(|n| n.category = id.clone()))
        }
    }
}

/// Whether something is in the place of the code.
pub fn is_aside(k: &Kalka) -> bool {
    k.aside().is_some()
}
pub fn beside<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(what) = k.aside() else { return };
    let name = match what {
        Aside::Categories => "Annotation categories",
        Aside::Prepare => "Prepare for developers",
        Aside::Automations => "When a frame is ready",
    };
    let go = (what == Aside::Automations && auto::can_run(k)).then(|| Press::new(t("Run on this frame"), msg(Msg::Auto(auto::Msg::Run))));
    let body = |ui: &mut Ui<'a, crate::Msg>| {
        // Inside of the clip of the panel, whose sides are 12.
        ui.col("all", bx().fill().gap(20.0).pads(4.0, 0.0, 4.0, 20.0).scroll(), |ui| {
            ui.about("beside", |ui| match what {
                Aside::Categories => categories::view(k, ui),
                Aside::Prepare => prepare::view(k, ui),
                Aside::Automations => auto::view(k, ui),
            })
        })
        .on_key(Key::Esc, Mods::NONE, msg(Msg::Back));
    };
    crate::aside::view(ui, t(name), msg(Msg::Back), body, "", go)
}

/// Where a frame stands, in words.
fn stands(r: Option<&Review>) -> &'static str {
    match r.map(|r| r.status) {
        None => "No status",
        Some(Status::Ready) => "Ready for dev",
        Some(Status::Changed) => "Changed",
        Some(Status::Completed) => "Completed",
    }
}
