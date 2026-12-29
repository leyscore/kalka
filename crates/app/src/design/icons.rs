// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Icons: the picker that places one or puts another in its place, the section of the one selected, and
//! the change of set for all those of a page or of the selection.
use crate::bell::Tone;
use super::bits::*;
use super::catalogue::State;
use super::iconify::{ACROSS, FOUND, FOUND_IN_SET, Iconify, SIDE, STEP, Set, Swap, draw};
use super::write::{List, Spot};
use super::{Inner, Pop, paints};
use crate::words::say;
use crate::{Kalka, shell, t};
use kalka_canvas::{STACK, Wake};
use kalka_doc::{Change, Cursor, Id};
use kalka_edit::Editor;
use kalka_gfx::{Gpu, Picture};
use kalka_style::icon::{self, ICON, icon_of, set_of, short};
use kalka_ui::theme::*;
use kalka_ui::{Align, Cx, Field, Float, Icon, Ink, Key, Mods, Rect, bx, txt};
use std::cell::{Cell, RefCell};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::mpsc::{Receiver, Sender, channel};
use kalka_here::Instant;

/// How large an icon is placed.
const PLACED: f32 = 24.0;
/// How many of the last used are kept.
const KEPT: usize = 24;
/// How long typing rests before it is searched for, in seconds.
const REST: f32 = 0.25;
/// Trips for drawings at the same time.
const TRIPS: usize = 4;
/// Icons drawn at once, and how many sheets of them the card keeps.
const DRAWN: usize = 64;
const SHEETS: usize = 32;
/// From one row of the grid to the next.
const ROW: f32 = 37.0;
/// Offered first to change to: the sets most designs use.
const USUAL: [&str; 10] = ["lucide", "tabler", "ph", "heroicons", "hugeicons", "material-symbols", "mdi", "ri", "solar", "iconoir"];

#[derive(Clone, Debug)]
pub enum Msg {
    /// Opens the picker, to place an icon or to put one in place of the one selected.
    Open(bool),
    Find(String),
    /// The arrows, by this many icons.
    Go(i32),
    Take(String),
    /// Searches in this set only; all of them when it is empty.
    In(String),
    /// Opens the list of sets to change to, or puts it away.
    Sets,
    FindSet(String),
    GoSet(i32),
    /// Changes the set of all the icons in hand.
    Change(String),
    /// Draws the icon as its set has it.
    Reset,
    Detach,
}

enum Got {
    Sets(Option<Vec<Set>>),
    /// For the question of this number.
    Names(u64, Option<Vec<String>>),
    /// What was asked, and what came.
    Drawn(Vec<String>, Option<Vec<(String, String)>>),
    Swapped(Vec<Id>, u64, Option<Vec<Swap>>),
    Sheet(Vec<String>, (bool, f32), (u32, u32, Vec<u8>)),
}
/// What waits for a drawing.
struct Due {
    tab: u64,
    /// In place of this one; placed as a new one without.
    of: Option<Id>,
    icon: String,
}
/// A row of the grid.
enum Row {
    Title(String),
    /// From one of the icons shown to another.
    Icons(usize, usize),
}
struct Sheet {
    picture: Picture,
    icons: Vec<String>,
    /// The last frame that showed it.
    seen: u64,
}

pub struct Icons {
    pub service: Iconify,
    line: (Sender<Got>, Receiver<Got>),
    sets: Vec<Set>,
    sets_state: State,
    /// The markup of each icon, by its name.
    drawings: HashMap<String, String>,
    asked: HashSet<String>,
    trips: usize,
    /// Shown since the last frame.
    wanted: RefCell<Vec<String>>,
    /// When a trip last failed: the next one waits a little.
    failed: Option<Instant>,

    // ---- the picker
    find: String,
    set: String,
    /// The set is the one of the last visit, which may be gone.
    back: bool,
    names: Vec<String>,
    state: State,
    question: u64,
    typed: Option<Instant>,
    /// Those of the document, and those taken last, once each.
    placed: Vec<String>,
    recent: Vec<String>,
    rows: Vec<Row>,
    all: Vec<String>,
    at: Option<usize>,
    set_find: String,
    set_at: usize,
    due: Option<Due>,
    changing: bool,

    // ---- the icons of the document
    follows: Option<(u64, Cursor)>,
    known: BTreeSet<Id>,
    of: (u64, Id, Vec<Id>),
    /// Those of the selection, of the page without one, and their sets with how many of each.
    here: Vec<Id>,
    from: Vec<(String, usize)>,

    // ---- their pictures
    look: (bool, f32),
    drawing: bool,
    sheets: HashMap<u64, Sheet>,
    cells: HashMap<String, (u64, usize)>,
    turn: u64,
}
impl Default for Icons {
    fn default() -> Self {
        Icons {
            service: Iconify::default(),
            line: channel(),
            sets: vec![],
            sets_state: State::Unasked,
            drawings: HashMap::new(),
            asked: HashSet::new(),
            trips: 0,
            wanted: RefCell::default(),
            failed: None,
            find: String::new(),
            set: String::new(),
            back: false,
            names: vec![],
            state: State::Unasked,
            question: 0,
            typed: None,
            placed: vec![],
            recent: vec![],
            rows: vec![],
            all: vec![],
            at: None,
            set_find: String::new(),
            set_at: 0,
            due: None,
            changing: false,
            follows: None,
            known: BTreeSet::new(),
            of: (u64::MAX, 0, vec![]),
            here: vec![],
            from: vec![],
            look: (false, 1.0),
            drawing: false,
            sheets: HashMap::new(),
            cells: HashMap::new(),
            turn: 0,
        }
    }
}

impl Icons {
    fn ask(&self, wake: &Wake, f: impl FnOnce(&Iconify) -> Got + Send + 'static) {
        let (s, tell, wake) = (self.service.clone(), self.line.0.clone(), wake.clone());
        kalka_here::thread::spawn(move || {
            let _ = tell.send(f(&s));
            wake()
        });
    }
    fn ask_sets(&mut self, wake: &Wake) {
        if matches!(self.sets_state, State::Unasked) {
            self.sets_state = State::Loading;
            self.ask(wake, |s| Got::Sets(s.sets()))
        }
    }
    fn set_info(&self, prefix: &str) -> Option<&Set> {
        self.sets.iter().find(|s| s.prefix == prefix)
    }
    fn set_name<'a>(&'a self, prefix: &'a str) -> &'a str {
        self.set_info(prefix).map_or(prefix, |s| &s.name)
    }

    /// The question changed: what was found for the last one goes at once.
    fn new_question(&mut self, now: bool) {
        self.question += 1;
        self.names.clear();
        self.at = None;
        self.state = if self.find.trim().is_empty() && self.set.is_empty() { State::Here } else { State::Loading };
        self.typed = (self.state == State::Loading).then(Instant::now);
        self.lay();
        if now && self.typed.is_some() {
            self.typed = Instant::now().checked_sub(std::time::Duration::from_secs(1)).or(self.typed)
        }
    }
    fn look_in(&mut self, set: String) {
        (self.back, self.set) = (false, set);
        self.new_question(true)
    }
    /// The grid: what was found, or the icons of the document, those used last and the rest of the set.
    fn lay_with(&mut self, recent: &[String]) {
        (self.rows, self.all) = Default::default();
        let finding = !self.find.trim().is_empty();
        let mut seen = HashSet::new();
        let first = [(t("In this file"), &self.placed[..]), (t("Recently used"), recent)];
        let last = (self.set_name(&self.set), &self.names[..]);
        let groups = first.into_iter().filter(|_| !finding).chain([last]);
        let mut rows = vec![];
        let mut all = vec![];
        for (name, icons) in groups {
            let from = all.len();
            all.extend(icons.iter().filter(|n| (finding || self.set.is_empty() || set_of(n) == self.set) && icon::is_name(n) && seen.insert(n.as_str())).cloned());
            if all.len() > from {
                // What is alone needs no name.
                if !finding && !(rows.is_empty() && name == last.0) {
                    rows.push(Row::Title(name.to_string()))
                }
                rows.extend((from..all.len()).step_by(ACROSS).map(|i| Row::Icons(i, (i + ACROSS).min(all.len()))))
            }
        }
        (self.rows, self.all) = (rows, all)
    }
    fn lay(&mut self) {
        let recent = std::mem::take(&mut self.recent);
        self.lay_with(&recent);
        self.recent = recent
    }

    /// The sets of the list, under their categories. To change to one, those that take a colour.
    fn listed(&self, change: bool) -> Vec<Line<'_>> {
        let q = self.set_find.trim().to_lowercase();
        let holds = |s: &&Set| (q.is_empty() || s.name.to_lowercase().contains(&q) || s.prefix.contains(&q)) && !(change && s.colored);
        let mut out = vec![];
        if change {
            let usual: Vec<&Set> = USUAL.iter().filter_map(|p| self.set_info(p)).filter(holds).collect();
            if !usual.is_empty() {
                out.push(Line::Title(t("Popular")));
                out.extend(usual.into_iter().map(Line::Set))
            }
        } else if q.is_empty() {
            out.push(Line::All)
        }
        let mut by: BTreeMap<&str, Vec<&Set>> = BTreeMap::new();
        for s in self.sets.iter().filter(holds).filter(|s| !(change && USUAL.contains(&&*s.prefix))) {
            by.entry(if s.category.is_empty() { t("Other sets") } else { &s.category }).or_default().push(s)
        }
        for (name, sets) in by {
            out.push(Line::Title(name));
            out.extend(sets.into_iter().map(Line::Set))
        }
        out
    }

    /// Keeps the list of the icons of the document, then those in hand.
    fn follow(&mut self, tab: u64, e: &Editor) {
        let d = &e.doc;
        let now = (d.rev(), e.body(), e.picked());
        if self.follows.is_some_and(|f| f.0 == tab) && (self.of.0, self.of.1, &self.of.2[..]) == now {
            return;
        }
        let changes = self.follows.filter(|f| f.0 == tab).map_or(&[Change::All][..], |f| d.changes_since(f.1));
        self.follows = Some((tab, d.cursor()));
        if changes.iter().any(|c| matches!(c, Change::All | Change::Pages)) {
            self.known = d.pages().iter().flat_map(|p| d.walk(p.body)).filter(|i| !icon_of(d, *i).is_empty()).collect()
        } else {
            for c in changes {
                let (top, all) = match *c {
                    Change::Attr(id, n) if n == *ICON => (id, false),
                    Change::Inserted { node, .. } | Change::Removed { node, .. } => (node, true),
                    _ => continue,
                };
                let here = d.has(top) && d.page_of(top).is_some();
                for id in d.walk(top).take(if all { usize::MAX } else { 1 }) {
                    if here && !icon_of(d, id).is_empty() {
                        self.known.insert(id);
                    } else {
                        self.known.remove(&id);
                    }
                }
            }
        }
        let picked: HashSet<Id> = e.picked().iter().copied().collect();
        let known = self.known.iter().copied().filter(|i| d.has(*i) && !icon_of(d, *i).is_empty());
        self.here = if picked.is_empty() { known.filter(|i| d.up(*i).last() == Some(e.body())).collect() } else { known.filter(|i| d.up(*i).any(|u| picked.contains(&u))).collect() };
        let mut from: BTreeMap<&str, usize> = BTreeMap::new();
        self.here.iter().for_each(|i| *from.entry(set_of(icon_of(d, *i))).or_default() += 1);
        self.from = from.into_iter().map(|(s, n)| (s.to_string(), n)).collect();
        self.of = (now.0, now.1, now.2.to_vec())
    }

    /// An icon in a box of this side, once it is drawn.
    fn show(&self, ui: &mut U, icon: &str, side: f32) {
        self.wanted.borrow_mut().push(icon.into());
        let at = self.cells.get(icon).and_then(|(s, i)| Some((self.sheets.get(s)?.picture, *i)));
        // It is asked for before the next frame, so there has to be one.
        let asks = if self.drawings.contains_key(icon) { !self.drawing } else { self.trips < TRIPS && !self.rests() && !self.asked.contains(icon) };
        if at.is_none() && asks {
            ui.again_in(0.0)
        }
        ui.paint("icon", bx().size(side, side), move |c, r| {
            let Some((p, i)) = at else { return };
            let k = side / SIDE;
            let (x, y) = ((i % ACROSS) as f32 * STEP + 2.0, (i / ACROSS) as f32 * STEP + 2.0);
            let wide = STEP * ACROSS as f32 * k;
            c.scene.push_clip(r);
            c.scene.image(Rect::new(r.x - x * k, r.y - y * k, wide, wide * p.h as f32 / p.w as f32), p, 0.0, 1.0);
            c.scene.pop_clip()
        });
    }

    fn rests(&self) -> bool {
        self.failed.is_some_and(|f| f.elapsed().as_secs_f32() < 4.0)
    }
    /// Asks for the drawings of what shows, and has those that came painted.
    fn paint(&mut self, gpu: &mut Gpu, wake: &Wake, look: (bool, f32)) {
        self.turn += 1;
        if self.look != look {
            self.look = look;
            self.cells.clear();
            self.sheets.drain().for_each(|s| gpu.free(s.1.picture))
        }
        let mut wanted = std::mem::take(self.wanted.get_mut());
        wanted.extend(self.due.iter().map(|d| d.icon.clone()));
        let mut seen = HashSet::new();
        wanted.retain(|n| seen.insert(n.clone()));
        for n in &wanted {
            if let Some((s, _)) = self.cells.get(n)
                && let Some(s) = self.sheets.get_mut(s)
            {
                s.seen = self.turn
            }
        }
        if self.trips < TRIPS && !self.rests() {
            let less: Vec<String> = wanted.iter().filter(|n| !self.drawings.contains_key(*n) && !self.asked.contains(*n)).cloned().collect();
            // Those that find no room are asked for once a trip is back, if they still show.
            for trip in Iconify::trips(less).into_iter().take(TRIPS - self.trips) {
                self.trips += 1;
                self.asked.extend(trip.iter().cloned());
                self.ask(wake, move |s| {
                    let got = s.drawn(&trip);
                    Got::Drawn(trip, got)
                })
            }
        }
        let todo: Vec<(String, String)> = wanted.into_iter().filter(|n| !self.cells.contains_key(n)).filter_map(|n| Some((self.drawings.get(&n)?.clone(), n))).map(|(svg, n)| (n, svg)).take(DRAWN).collect();
        if self.drawing || todo.is_empty() {
            return;
        }
        let ink = INK.of(look.0).0;
        let (tell, wake) = (self.line.0.clone(), wake.clone());
        let work = move || {
            let (icons, svgs): (Vec<String>, Vec<String>) = todo.into_iter().unzip();
            let drawn = draw(&svgs, &format!("#{ink:08x}"), look.1);
            let _ = tell.send(Got::Sheet(icons, look, drawn));
            wake()
        };
        self.drawing = kalka_here::thread::Builder::new().stack_size(STACK).spawn(work).is_ok()
    }
    fn keep(&mut self, gpu: &mut Gpu, icons: Vec<String>, (w, h, px): (u32, u32, Vec<u8>)) {
        if self.sheets.len() >= SHEETS
            && let Some(old) = self.sheets.iter().min_by_key(|s| s.1.seen).map(|s| *s.0)
            && let Some(s) = self.sheets.remove(&old)
        {
            gpu.free(s.picture);
            s.icons.iter().for_each(|i| _ = self.cells.remove(i))
        }
        let Some(picture) = gpu.add(w, h, &px) else {
            // What cannot be shown is not drawn again and again.
            icons.iter().for_each(|i| _ = self.drawings.remove(i));
            return;
        };
        self.turn += 1;
        self.cells.extend(icons.iter().enumerate().map(|(i, n)| (n.clone(), (self.turn, i))));
        self.sheets.insert(self.turn, Sheet { picture, icons, seen: self.turn });
    }
}
enum Line<'a> {
    Title(&'a str),
    /// Every set.
    All,
    Set(&'a Set),
}

/// The icon selected, alone.
fn lone(e: &Editor) -> Option<Id> {
    e.picked().first().copied().filter(|i| e.picked().len() == 1 && e.doc.is_layer(*i) && !icon_of(&e.doc, *i).is_empty())
}

impl Kalka {
    /// Before each frame: takes what came, and asks for what shows.
    pub(crate) fn follow_icons(&mut self, gpu: &mut Gpu, cx: &mut Cx) {
        let look = (self.light(), cx.scale());
        while let Ok(g) = self.design.icons.line.1.try_recv() {
            let i = &mut self.design.icons;
            match g {
                Got::Sets(Some(s)) => {
                    (i.sets, i.sets_state) = (s, State::Here);
                    i.lay()
                }
                Got::Sets(None) => i.sets_state = State::Failed,
                Got::Names(q, got) if q == i.question => {
                    if got.as_ref().is_none_or(Vec::is_empty) && i.back && i.find.trim().is_empty() {
                        i.look_in(String::new());
                        continue;
                    }
                    i.state = if got.is_some() { State::Here } else { State::Failed };
                    i.names = got.unwrap_or_default();
                    i.lay()
                }
                Got::Names(..) => {}
                Got::Drawn(asked, got) => {
                    i.trips -= 1;
                    match got {
                        Some(l) => i.drawings.extend(l),
                        // Asked again the next time they show.
                        None => {
                            asked.iter().for_each(|n| _ = i.asked.remove(n));
                            i.failed = Some(Instant::now())
                        }
                    }
                    if i.due.as_ref().is_some_and(|d| asked.contains(&d.icon)) {
                        self.do_due()
                    }
                }
                Got::Sheet(icons, of, drawn) => {
                    i.drawing = false;
                    if of == i.look {
                        i.keep(gpu, icons, drawn)
                    }
                }
                Got::Swapped(ids, tab, got) => {
                    i.changing = false;
                    self.change_icons(&ids, tab, got)
                }
            }
        }
        let Some(tab) = self.tabs.get(self.tab) else { return };
        let i = &mut self.design.icons;
        i.follow(tab.care.id, &tab.edit);
        // The names of the sets are only asked for once there is an icon to say the set of.
        if !i.here.is_empty() {
            i.ask_sets(&self.wake)
        }
        if let Some(since) = i.typed {
            let rests = since.elapsed().as_secs_f32();
            if rests >= REST {
                i.typed = None;
                let (q, words, set) = (i.question, i.find.trim().to_string(), i.set.clone());
                i.ask(&self.wake, move |s| Got::Names(q, if words.is_empty() { s.listed(&set) } else { s.found(&words, &set) }))
            } else {
                cx.again_in(REST - rests + 0.01)
            }
        }
        i.paint(gpu, &self.wake, look)
    }

    fn want_icon(&mut self, of: Option<Id>, icon: String) {
        let here = self.design.icons.drawings.contains_key(&icon);
        self.design.icons.asked.remove(&icon);
        self.design.icons.failed = None;
        self.design.icons.due = Some(Due { tab: self.now().care.id, of, icon });
        if here {
            self.do_due()
        }
    }
    fn do_due(&mut self) {
        let Some(Due { tab, of, icon }) = self.design.icons.due.take() else { return };
        let Some(svg) = self.design.icons.drawings.get(&icon).cloned() else {
            self.say_so(Tone::Wrong, t("This icon couldn’t be added.").into());
            return;
        };
        let at = tab;
        let Some(tab) = self.tabs.iter_mut().find(|t| t.care.id == tab) else { return };
        match of {
            Some(id) => {
                let d = &mut tab.edit.doc;
                if d.has(id) && !icon_of(d, id).is_empty() {
                    let redrawn = icon::is_redrawn(d, id);
                    d.begin("Swap icon");
                    icon::redraw(d, id, &icon, &svg);
                    d.commit();
                    // What was drawn by hand is one step away.
                    if redrawn && self.tabs[self.tab].care.id == at {
                        crate::bell::done(self, say("{0} replaced the icon you had edited.", &[&short(&icon)]))
                    }
                }
            }
            None => {
                let Some((html, w, h)) = icon::layer(&svg, &icon, PLACED) else { return };
                tab.with_sight(|e, s| {
                    e.doc.begin("Insert icon");
                    e.place(s, &[(&html, w, h)], None);
                    e.doc.commit()
                });
            }
        }
    }
    /// Draws icons again with those of another set, in one step.
    fn change_icons(&mut self, ids: &[Id], tab: u64, got: Option<Vec<Swap>>) {
        let Some(got) = got else {
            self.say_so(Tone::Wrong, t("The icons couldn’t be changed. Check your connection.").into());
            return;
        };
        let Some(tab) = self.tabs.iter_mut().find(|t| t.care.id == tab) else { return };
        let d = &mut tab.edit.doc;
        let (mut done, mut lost) = (0, 0);
        d.begin("Change icon set");
        for id in ids {
            let now = if d.has(*id) { icon_of(d, *id).to_string() } else { continue };
            match got.iter().find(|s| s.from == now) {
                Some(s) => done += icon::redraw(d, *id, &s.to, &s.svg) as usize,
                None => lost += 1,
            }
        }
        d.commit();
        self.design.icons.drawings.extend(got.into_iter().map(|s| (s.to, s.svg)));
        match (done, lost) {
            (0, _) => self.notice = Some(t("No icon of this set matches the ones in use.").into()),
            (_, 0) => self.say_so(Tone::Done, say("Icons changed: {0}.", &[&done])),
            _ => self.say_so(Tone::Done, say("Icons changed: {0}. Without a match in this set: {1}.", &[&done, &lost])),
        }
    }
    fn close_icons(&mut self) {
        self.pop = None;
        self.design.inner = None
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Open(swap) => {
            let pop = shell::Pop::Design(if swap { Pop::SwapIcon } else { Pop::Icons });
            if k.pop == Some(pop) {
                return k.close_icons();
            }
            let e = &k.now().edit;
            let now = if swap { let Some(id) = lone(e) else { return }; set_of(icon_of(&e.doc, id)).to_string() } else { String::new() };
            let d = &e.doc;
            // Each kind of icon of the document once, drawn as it is there.
            let mut kinds: BTreeMap<String, Id> = BTreeMap::new();
            for id in k.design.icons.known.iter().filter(|i| d.has(**i)) {
                let n = icon_of(d, *id);
                if icon::is_name(n) && !kinds.contains_key(n) && !icon::is_redrawn(d, *id) {
                    kinds.insert(n.into(), *id);
                }
            }
            let own: Vec<(String, Option<String>)> = kinds.into_iter().map(|(n, id)| (n.clone(), (!k.design.icons.drawings.contains_key(&n)).then(|| icon::clean(&d.outer_html(id), &n)).flatten())).collect();
            let i = &mut k.design.icons;
            i.placed = own.iter().map(|o| o.0.clone()).collect();
            i.drawings.extend(own.into_iter().filter_map(|(n, svg)| Some((n, svg?))));
            i.recent = k.own.prefs.icons_used.clone();
            i.find.clear();
            i.back = !swap && !k.own.prefs.icon_set.is_empty();
            i.set = if swap { now } else { k.own.prefs.icon_set.clone() };
            if i.sets_state == State::Failed {
                i.sets_state = State::Unasked
            }
            i.ask_sets(&k.wake);
            i.new_question(true);
            k.design.inner = None;
            k.pop = Some(pop)
        }
        Msg::Find(s) => {
            k.design.icons.find = s;
            k.design.icons.new_question(false)
        }
        Msg::Go(by) => {
            let i = &mut k.design.icons;
            let many = i.all.len() as i32;
            if many > 0 {
                i.at = Some(i.at.map_or(0, |a| (a as i32 + by).clamp(0, many - 1) as usize))
            }
        }
        Msg::Take(icon) => {
            let swap = k.pop == Some(shell::Pop::Design(Pop::SwapIcon));
            k.close_icons();
            let used = icon.clone();
            k.own.prefs.set(|p| {
                p.icons_used.retain(|i| *i != used);
                p.icons_used.insert(0, used);
                p.icons_used.truncate(KEPT)
            });
            if !swap {
                return k.want_icon(None, icon);
            }
            let e = &k.now().edit;
            let Some(id) = lone(e).filter(|i| icon_of(&e.doc, *i) != icon) else { return };
            k.want_icon(Some(id), icon)
        }
        Msg::Reset => {
            let e = &k.now().edit;
            let Some((id, icon)) = lone(e).map(|i| (i, icon_of(&e.doc, i).to_string())) else { return };
            k.want_icon(Some(id), icon)
        }
        Msg::Detach => {
            let e = &mut k.now_mut().edit;
            let all = e.picked().to_vec();
            e.doc.begin("Detach icon");
            all.into_iter().for_each(|i| icon::unmark(&mut e.doc, i));
            e.doc.commit()
        }
        Msg::In(set) => {
            k.design.inner = None;
            k.design.icons.set_find.clear();
            k.own.prefs.set(|p| p.icon_set.clone_from(&set));
            k.design.icons.look_in(set)
        }
        Msg::Sets => {
            let i = &mut k.design.icons;
            i.set_find.clear();
            i.set_at = 0;
            if i.sets_state == State::Failed {
                i.sets_state = State::Unasked;
                i.ask_sets(&k.wake)
            }
            let pop = shell::Pop::Design(Pop::IconSets);
            if matches!(k.pop, Some(shell::Pop::Design(Pop::Icons | Pop::SwapIcon))) {
                k.design.inner = (k.design.inner != Some(Inner::IconSets)).then_some(Inner::IconSets)
            } else if !i.changing {
                k.pop = (k.pop != Some(pop)).then_some(pop)
            }
        }
        Msg::FindSet(s) => (k.design.icons.set_find, k.design.icons.set_at) = (s, 0),
        Msg::GoSet(by) => {
            let i = &mut k.design.icons;
            let many = i.listed(k.pop == Some(shell::Pop::Design(Pop::IconSets))).iter().filter(|l| !matches!(l, Line::Title(_))).count() as i32;
            i.set_at = (i.set_at as i32 + by).clamp(0, (many - 1).max(0)) as usize
        }
        Msg::Change(set) => {
            k.pop = None;
            let t = &k.tabs[k.tab];
            let d = &t.edit.doc;
            let i = &mut k.design.icons;
            let ids: Vec<Id> = i.here.iter().copied().filter(|id| set_of(icon_of(d, *id)) != set).collect();
            if i.changing || ids.is_empty() {
                return;
            }
            i.changing = true;
            let kinds: BTreeSet<String> = ids.iter().map(|id| icon_of(d, *id).to_string()).collect();
            let (kinds, tab): (Vec<String>, u64) = (kinds.into_iter().collect(), t.care.id);
            i.ask(&k.wake, move |s| Got::Swapped(ids, tab, s.swapped(&kinds, &set)))
        }
    }
}

fn m(m: Msg) -> crate::Msg {
    msg(super::Msg::Icons(m))
}
/// `12345` as `12 345`.
fn thousands(n: usize) -> String {
    let s = n.to_string();
    s.bytes().enumerate().fold(String::new(), |mut out, (i, b)| {
        if i > 0 && (s.len() - i).is_multiple_of(3) {
            out.push(' ')
        }
        out.push(b as char);
        out
    })
}

/// The picker.
pub fn picker<'a>(k: &'a Kalka, ui: &mut U<'a>, place: Float) {
    const W: f32 = 320.0;
    let i = &k.design.icons;
    let swap = k.pop == Some(shell::Pop::Design(Pop::SwapIcon));
    let e = &k.now().edit;
    let now = lone(e).filter(|_| swap).map(|id| icon_of(&e.doc, id));
    let finding = !i.find.trim().is_empty();
    ui.popover("icons", place, bx().w(W), CLOSE, |ui| {
        popover_title(ui, if swap { "Swap icon" } else { "Insert icon" });
        ui.row("search", bx().fill_w().h(44.0).mid().pad_xy(8.0, 0.0), |ui| {
            ui.row("box", bx().fill().h(28.0).mid().gap(6.0).pads(8.0, 0.0, 4.0, 0.0).round(6.0).bg(FIELD), |ui| {
                ui.icon(Icon::Search, 14.0, INK_MUTED);
                let take = i.all.get(i.at.unwrap_or(0)).map_or(CLOSE, |n| m(Msg::Take(n.clone())));
                ui.field("q", &i.find, Field::new(txt(13.0)).hint(t("Search icons…")).auto().at(bx().fill()))
                    .on_text(|s| m(Msg::Find(s)))
                    .on_key(Key::Down, Mods::NONE, m(Msg::Go(if i.at.is_none() { 0 } else { ACROSS as i32 })))
                    .on_key(Key::Up, Mods::NONE, m(Msg::Go(-(ACROSS as i32))))
                    .on_key(Key::Tab, Mods::NONE, m(Msg::Go(1)))
                    .on_key(Key::Tab, Mods::SHIFT, m(Msg::Go(-1)))
                    .on_key(Key::Enter, Mods::NONE, take);
                ui.stack("set", bx().h(20.0), |ui| {
                    ui.row("b", bx().h(20.0).mid().gap(4.0).pad_xy(6.0, 0.0).round(4.0).hover(FIELD_HOVER), |ui| {
                        let name = if i.set.is_empty() { t("All icon sets") } else { i.set_name(&i.set) };
                        let wide = ui.width(name, txt(12.0)).ceil().min(84.0);
                        ui.row("name", bx().w(wide).clip(), |ui| {
                            ui.text(name, txt(12.0).color(INK_MUTED).fill());
                        });
                        ui.icon(Icon::ChevronDown, 12.0, INK_FAINT);
                    })
                    .on_press(|_| m(Msg::Sets));
                    if k.design.inner == Some(Inner::IconSets) {
                        sets(k, ui, Float::UnderRight(4.0), false)
                    }
                });
            });
        });
        let seen: Cell<Option<usize>> = Cell::new(i.at);
        if i.all.is_empty() {
            ui.row("none", bx().fill_w().h(273.0).center().pad_xy(24.0, 0.0), |ui| {
                let words = match i.state {
                    State::Failed => t("The icons didn’t load. Check that you are online."),
                    State::Loading => t(if finding { "Searching…" } else { "Loading icons…" }),
                    _ if finding || !i.set.is_empty() => t("No icons found"),
                    _ => t("Search 200,000 open source icons by name"),
                };
                ui.text(words, txt(12.0).color(INK_MUTED).wrap());
            });
        } else {
            let row_of = |at: usize| i.rows.iter().position(|r| matches!(r, Row::Icons(a, b) if (*a..*b).contains(&at)));
            // A new question starts from the top.
            let ticket = Some(i.at.and_then(row_of).map_or((0, i.question << 32), |r| (r, (i.question << 32) + 1 + i.at.unwrap_or(0) as u64)));
            ui.row("grid", bx().fill_w().pads(8.0, 0.0, 2.0, 0.0), |ui| {
                ui.list("all", bx().fill_w().h(273.0), i.rows.len(), ROW, ticket, |ui, r| match &i.rows[r] {
                    Row::Title(s) => {
                        ui.row(("title", r), bx().fill_w().h(ROW).align(Align::End).pads(4.0, 0.0, 0.0, 6.0), |ui| {
                            ui.text(s, txt(12.0).color(INK_MUTED));
                        });
                    }
                    Row::Icons(a, b) => {
                        // Those further down come before they show.
                        if let Some(Row::Icons(a, b)) = i.rows.get(r + 8) {
                            i.wanted.borrow_mut().extend_from_slice(&i.all[*a..*b])
                        }
                        ui.row(("row", r), bx().h(ROW).gap(1.0), |ui| {
                            for n in *a..*b {
                                let name = &i.all[n];
                                let on = i.at == Some(n);
                                let b = bx().size(36.0, 36.0).center().round(6.0).bg(if on { MENU_HOVER } else { Ink::CLEAR }).hover(MENU_HOVER);
                                let b = if now == Some(name) { b.border(ACCENT) } else { b };
                                ui.row(n, b, |ui| {
                                    if ui.hot() {
                                        seen.set(Some(n))
                                    }
                                    i.show(ui, name, SIDE)
                                })
                                .on_click(m(Msg::Take(name.clone())));
                            }
                        });
                    }
                });
            });
        }
        ui.hline();
        ui.row("foot", bx().fill_w().h(30.0).mid().gap(6.0).pad_xy(12.0, 0.0), |ui| {
            let quiet = txt(12.0).color(INK_MUTED);
            let info = |s: &Set| if s.license.is_empty() { s.name.clone() } else { format!("{}, {}", s.name, s.license) };
            if let Some(n) = seen.get().and_then(|n| i.all.get(n)) {
                ui.text(short(n), txt(12.0));
                ui.text(i.set_info(set_of(n)).map_or_else(|| set_of(n).to_string(), info), quiet.fill());
            } else if finding {
                let n = i.names.len();
                let most = n >= if i.set.is_empty() { FOUND } else { FOUND_IN_SET };
                if i.state == State::Here && n > 0 {
                    ui.text(say("Results: {0}", &[&format!("{n}{}", if most { "+" } else { "" })]), quiet);
                }
            } else if let Some(s) = i.set_info(&i.set) {
                ui.text(format!("{}, {}", info(s), thousands(s.total)), quiet.fill());
            }
        });
    });
}

/// The list of sets, to look in one or to change to one.
fn sets<'a>(k: &'a Kalka, ui: &mut U<'a>, place: Float, change: bool) {
    const ROW: f32 = 30.0;
    let i = &k.design.icons;
    let all = i.listed(change);
    let say_of = |l: &Line| match l {
        Line::Title(_) => CLOSE,
        Line::All => m(Msg::In(String::new())),
        Line::Set(s) if change => m(Msg::Change(s.prefix.clone())),
        Line::Set(s) => m(Msg::In(s.prefix.clone())),
    };
    let on = all.iter().enumerate().filter(|l| !matches!(l.1, Line::Title(_))).nth(i.set_at).map(|l| l.0);
    let close = if change { CLOSE } else { close_inner() };
    ui.popover("sets", place, bx().w(256.0), close, |ui| {
        ui.row("search", bx().fill_w().h(38.0).mid().gap(8.0).pad_xy(11.0, 0.0), |ui| {
            ui.icon(Icon::Search, 14.0, INK_FAINT);
            ui.field("q", &i.set_find, Field::new(txt(13.0)).hint(t("Search icon sets…")).auto().at(bx().fill()))
                .on_text(|s| m(Msg::FindSet(s)))
                .on_key(Key::Down, Mods::NONE, m(Msg::GoSet(1)))
                .on_key(Key::Up, Mods::NONE, m(Msg::GoSet(-1)))
                .on_key(Key::Enter, Mods::NONE, on.map_or(CLOSE, |n| say_of(&all[n])));
        });
        ui.hline();
        if i.sets.is_empty() || all.is_empty() {
            ui.row("none", bx().fill_w().h(60.0).center().pad_xy(12.0, 0.0), |ui| {
                let words = match i.sets_state {
                    State::Failed => "The icons didn’t load. Check that you are online.",
                    State::Here => "No icon set matches",
                    _ => "Loading icon sets…",
                };
                ui.text(t(words), txt(12.0).color(INK_MUTED).wrap());
            });
            return;
        }
        ui.row("in", bx().fill_w().pad(5.0), |ui| {
            let show = on.map(|n| (n, 1 + n as u64));
            ui.list("all", bx().fill_w().h((all.len() as f32 * ROW).min(252.0)), all.len(), ROW, show, |ui, n| {
                let row = bx().fill_w().h(ROW).mid().gap(8.0).pad_xy(8.0, 0.0);
                let l = &all[n];
                let (name, more, now) = match l {
                    Line::Title(s) => {
                        ui.row(n, row, |ui| {
                            ui.text(*s, txt(12.0).color(INK_FAINT));
                        });
                        return;
                    }
                    Line::All => (t("All icon sets"), String::new(), i.set.is_empty()),
                    Line::Set(s) => {
                        let used = i.from.iter().find(|f| change && f.0 == s.prefix);
                        (&*s.name, used.map_or_else(|| thousands(s.total), |f| say("{0} in use", &[&f.1])), !change && i.set == s.prefix)
                    }
                };
                ui.row(n, row.round(6.0).bg(if on == Some(n) { MENU_HOVER } else { Ink::CLEAR }).hover(MENU_HOVER), |ui| {
                    ui.text(name, txt(13.0).fill());
                    ui.text(more, txt(12.0).color(INK_FAINT));
                    if now {
                        ui.icon(Icon::Tick, 14.0, INK);
                    }
                })
                .on_click(say_of(l));
            });
        });
    });
}

/// The section of the icon selected.
pub fn section<'a>(ui: &mut U<'a>, c: Cards<'a>) {
    let e = &c.k.now().edit;
    let Some(id) = lone(e).filter(|_| c.here()) else { return };
    let (k, d) = (c.k, &e.doc);
    let i = &k.design.icons;
    let name = icon_of(d, id);
    let redrawn = icon::is_redrawn(d, id);
    ui.col("icon", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, "Icon", |ui| {
            if redrawn {
                ui.text(t("Modified"), txt(12.0).color(INK_MUTED));
                small(ui, Icon::Undo, "Reset icon", false, m(Msg::Reset))
            }
            small(ui, Icon::Unlink, "Detach icon", false, m(Msg::Detach))
        });
        ui.stack("swap", bx().fill_w().h(28.0), |ui| {
            ui.row("b", bx().fill().mid().gap(8.0).pads(8.0, 0.0, 9.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                i.show(ui, name, 14.0);
                ui.text(short(name), txt(13.0));
                ui.text(i.set_name(set_of(name)), txt(13.0).color(INK_MUTED).fill());
                ui.icon(Icon::ChevronDown, 12.0, INK_FAINT);
            })
            .tip(t("Swap icon"), "")
            .on_press(|_| m(Msg::Open(true)));
            if c.is_open(Pop::SwapIcon) {
                picker(k, ui, Float::BesideLeft(18.0))
            }
        });
        let x = Spot::new(List::Icon, 0);
        if c.s.paint(x).is_some() {
            named(ui, "Icon color", |ui| paints::color(ui, c, x))
        }
    });
}

/// The set of all the icons of the page, or of the selection.
pub fn all_here<'a>(ui: &mut U<'a>, k: &'a Kalka) {
    let i = &k.design.icons;
    if i.here.is_empty() || lone(&k.now().edit).is_some() || k.design.style().is_some() {
        return;
    }
    ui.col("icons", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, "Icons", |ui| {
            ui.text(i.here.len().to_string(), txt(12.0).color(INK_MUTED));
            ui.space(5.0);
        });
        ui.stack("set", bx().fill_w().h(28.0), |ui| {
            let shown = if i.changing { t("Changing icons…") } else if let [one] = &i.from[..] { i.set_name(&one.0) } else { t("Several sets") };
            ui.choice("v", shown, m(Msg::Sets)).tip(t("Change the icon set"), "");
            if k.pop == Some(shell::Pop::Design(Pop::IconSets)) {
                sets(k, ui, Float::UnderRight(4.0), true)
            }
        });
    });
}


#[cfg(test)]
mod tests {
    use super::super::iconify::Iconify;
    use crate::Kalka;
    use kalka_doc::Id;
    use kalka_style::icon;
    use kalka_ui::{Harness, Key, Mods};
    use serde_json::{Value, json};
    use std::io::{BufRead, BufReader, Write};
    use std::sync::{Arc, Mutex};

    /// The shapes these icons have here: enough to tell them apart in a picture.
    fn body(set: &str, name: &str) -> String {
        let d = match name {
            "trash" | "trash-2" => "M4 6h16M6 6l1 15h10l1-15M9 6V3h6v3",
            "home" | "house" => "M3 11 12 3l9 8M5 10v11h14V10",
            "check" => "m4 12 5 6L20 6",
            "star" => "m12 3 3 6 6 1-4 5 1 6-6-3-6 3 1-6-4-5 6-1z",
            _ => "M4 4h16v16H4zM4 12h16",
        };
        let look = if set == "ph" { "fill=\"currentColor\"" } else { "fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linejoin=\"round\"" };
        format!("<path {look} d=\"{d}\"/>")
    }
    /// A service on this computer, and what it was asked.
    fn service() -> (Arc<Mutex<Vec<String>>>, Iconify) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let s = Iconify { host: format!("http://{}", l.local_addr().unwrap()), ..Iconify::default() };
        let asked = Arc::new(Mutex::new(vec![]));
        let log = asked.clone();
        kalka_here::thread::spawn(move || {
            for mut s in l.incoming().flatten() {
                let mut r = BufReader::new(s.try_clone().unwrap());
                let mut first = String::new();
                r.read_line(&mut first).unwrap();
                let mut h = String::new();
                while r.read_line(&mut h).is_ok_and(|n| n > 2) {
                    h.clear()
                }
                let path = first.split(' ').nth(1).unwrap_or("").to_string();
                log.lock().unwrap().push(path.clone());
                let lucide: Vec<String> = ["home", "trash-2", "check", "star"].map(String::from).into_iter().chain((0..300).map(|i| format!("box-{i}-of-many"))).collect();
                let answer: Option<Value> = if path == "/collections" {
                    let set = |name: &str, total: usize, kind: &str, license: &str| json!({"name": name, "total": total, "category": kind, "license": {"title": license}, "palette": kind == "Emoji"});
                    Some(json!({"lucide": set("Lucide", 1604, "UI 24px", "ISC"), "ph": set("Phosphor", 9072, "UI 24px", "MIT"), "noto": set("Noto Emoji", 3710, "Emoji", "Apache 2.0"), "tabler": set("Tabler Icons", 5986, "UI 24px", "MIT"), "akar-icons": set("Akar Icons", 454, "UI 24px", "MIT")}))
                } else if path == "/collection?prefix=lucide" {
                    Some(json!({"uncategorized": lucide}))
                } else if path == "/collection?prefix=ph" {
                    Some(json!({"uncategorized": ["house", "trash", "trash-bold", "check"]}))
                } else if path.starts_with("/search?query=home&") && path.ends_with("prefix=ph") {
                    Some(json!({"icons": ["ph:house"]}))
                } else if path.starts_with("/search?query=trash") {
                    Some(json!({"icons": ["lucide:trash-2", "ph:trash", "ph:trash-bold"]}))
                } else if let Some((set, names)) = path[1..].split_once(".json?icons=") {
                    let icons: serde_json::Map<String, Value> = names.split([',']).flat_map(|n| n.split("%2C")).map(|n| (n.to_string(), json!({"body": body(set, n)}))).collect();
                    Some(json!({"prefix": set, "width": 24, "height": 24, "icons": icons}))
                } else {
                    path.starts_with("/search").then(|| json!({"icons": []}))
                };
                let (status, body) = answer.map_or(("404 Not Found", String::new()), |b| ("200 OK", b.to_string()));
                let _ = write!(s, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
            }
        });
        (asked, s)
    }
    fn placed(name: &str, left: u32) -> String {
        let svg = icon::clean(&format!("<svg viewBox=\"0 0 24 24\">{}</svg>", body("lucide", name)), &format!("lucide:{name}")).unwrap();
        icon::layer(&svg, &format!("lucide:{name}"), 24.0).unwrap().0.replacen("display: block", &format!("position:absolute;left:{left}px;top:40px;color:#e5484d;display:block"), 1)
    }
    fn app(inside: &str, service: Iconify) -> Option<Harness<Kalka>> {
        let mut d = kalka_files::blank();
        let board = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 400.0, 300.0));
        d.read_nodes(inside, board);
        d.start_history();
        let mut k = Kalka::new(Arc::new(|| {}));
        k.add(crate::state::Tab::new(d, None));
        k.design.icons.service = service;
        let mut h = Harness::new(k, 1440.0, 1000.0);
        if !h.open_gpu() {
            return None;
        }
        h.frame();
        Some(h)
    }
    fn icons(h: &Harness<Kalka>) -> Vec<(Id, String)> {
        let e = &h.app.now().edit;
        e.doc.walk(e.body()).map(|i| (i, icon::icon_of(&e.doc, i).to_string())).filter(|i| !i.1.is_empty()).collect()
    }
    fn names(h: &Harness<Kalka>) -> Vec<String> {
        icons(h).into_iter().map(|i| i.1).collect()
    }
    fn calm(h: &mut Harness<Kalka>) {
        let mut turns = 0;
        h.until(|k| {
            turns += 1;
            turns > 20 && !k.design.icons.drawing && k.design.icons.trips == 0
        });
        h.frame();
        h.frame()
    }
    fn shot(h: &mut Harness<Kalka>, name: &str) {
        let Ok(folder) = std::env::var("KALKA_SHOTS") else { return };
        h.scale = 2.0;
        for _ in 0..4 {
            h.pixels();
            calm(h)
        }
        h.shot(&format!("{folder}/{name}.png"));
        h.scale = 1.0;
        h.frame();
        calm(h)
    }
    fn open(h: &mut Harness<Kalka>, swap: bool) {
        super::update(&mut h.app, super::Msg::Open(swap));
        h.frame();
        calm(h)
    }

    #[test]
    fn an_icon_is_found_and_placed() {
        let (asked, s) = service();
        let Some(mut h) = app("", s) else { return };
        assert!(asked.lock().unwrap().is_empty(), "nothing is asked before there is an icon to show");
        open(&mut h, false);
        assert!(h.sees("Search 200,000 open source icons by name"));
        shot(&mut h, "icons-start");
        h.type_text("trash");
        h.until(|k| k.design.icons.all.len() == 3);
        calm(&mut h);
        assert_eq!(h.app.design.icons.cells.len(), 3);
        let searches = asked.lock().unwrap().iter().filter(|p| p.starts_with("/search")).count();
        assert_eq!(searches, 1, "one question for a word, not one a letter");
        h.key(Key::Down, Mods::NONE);
        h.key(Key::Tab, Mods::NONE);
        h.frame();
        assert!(h.sees("Phosphor, MIT"));
        shot(&mut h, "icons-found");
        h.key(Key::Enter, Mods::NONE);
        h.until(|k| !k.now().edit.picked().is_empty());
        assert_eq!(names(&h), ["ph:trash"]);
        assert_eq!(h.app.own.prefs.icons_used, ["ph:trash"]);
        let d = &h.app.now().edit.doc;
        assert_eq!(d.style(icons(&h)[0].0, "width"), "24px");
        // A whole set: only what shows is drawn.
        super::update(&mut h.app, super::Msg::Open(false));
        super::update(&mut h.app, super::Msg::In("lucide".into()));
        h.until(|k| k.design.icons.all.len() > 300);
        calm(&mut h);
        assert!(h.sees("Lucide") && h.app.design.icons.cells.len() < 200, "{}", h.app.design.icons.cells.len());
        shot(&mut h, "icons-set");
        super::update(&mut h.app, super::Msg::Sets);
        h.frame();
        h.frame();
        assert!(h.sees("Noto Emoji") && h.sees("All icon sets"));
        shot(&mut h, "icons-sets");
        h.app.now_mut().edit.undo();
        assert!(names(&h).is_empty());
    }

    #[test]
    fn an_icon_is_swapped_in_its_place() {
        let (_, s) = service();
        let Some(mut h) = app(&placed("home", 40), s) else { return };
        let id = icons(&h)[0].0;
        h.app.now_mut().edit.pick([id]);
        h.until(|k| k.design.icons.sets.len() == 5);
        calm(&mut h);
        assert!(h.tipped("Icon color").is_some() && h.sees("Lucide") && !h.sees("Modified"));
        shot(&mut h, "icon-one");
        open(&mut h, true);
        h.until(|k| k.design.icons.all.len() > 300);
        calm(&mut h);
        assert!(h.sees("In this file"));
        shot(&mut h, "icon-swap");
        super::update(&mut h.app, super::Msg::Take("lucide:check".into()));
        h.until(|k| icon::icon_of(&k.now().edit.doc, id) == "lucide:check");
        let d = &mut h.app.now_mut().edit.doc;
        assert_eq!((d.style(id, "left"), d.style(id, "color"), d.layer_name(id)), ("40px", "#e5484d", "check".to_string()));
        // A shape changed by hand is not lost without a word.
        let path = d.children(id).next().unwrap();
        d.begin("Draw");
        d.set_attr(path, kalka_doc::Name::of("d"), "M0 0h9");
        d.commit();
        calm(&mut h);
        assert!(h.sees("Modified"));
        super::update(&mut h.app, super::Msg::Open(true));
        super::update(&mut h.app, super::Msg::Take("lucide:star".into()));
        h.until(|k| icon::icon_of(&k.now().edit.doc, id) == "lucide:star");
        h.frame();
        h.frame();
        assert!(h.sees("star replaced the icon you had edited.") && h.sees("Undo"));
        h.app.now_mut().edit.undo();
        super::update(&mut h.app, super::Msg::Reset);
        h.until(|k| !icon::is_redrawn(&k.now().edit.doc, id));
        let run = |h: &mut Harness<Kalka>| h.send(crate::Msg::Do(crate::Command::DetachIcon));
        assert!(crate::commands::can(&h.app, crate::Command::DetachIcon));
        run(&mut h);
        assert!(names(&h).is_empty() && !crate::commands::can(&h.app, crate::Command::DetachIcon));
    }

    #[test]
    fn a_page_changes_its_set_in_one_step() {
        let (_, s) = service();
        let all: String = ["home", "trash-2", "check", "star"].iter().zip(1..).map(|(n, i)| placed(n, i * 40)).collect();
        let Some(mut h) = app(&all, s) else { return };
        h.until(|k| k.design.icons.sets.len() == 5);
        calm(&mut h);
        assert!(h.sees("Icons") && h.sees("Lucide"));
        super::update(&mut h.app, super::Msg::Sets);
        h.frame();
        h.frame();
        assert!(h.sees("Popular") && h.sees("4 in use") && !h.sees("Noto Emoji"));
        shot(&mut h, "icons-change");
        super::update(&mut h.app, super::Msg::Change("ph".into()));
        h.until(|k| !k.design.icons.changing);
        h.frame();
        assert_eq!(names(&h), ["ph:house", "ph:trash", "ph:check", "lucide:star"]);
        assert_eq!(h.app.notice.as_deref(), Some("Icons changed: 3. Without a match in this set: 1."));
        calm(&mut h);
        assert!(h.sees("Several sets"));
        shot(&mut h, "icons-changed");
        h.app.now_mut().edit.undo();
        assert_eq!(names(&h)[0], "lucide:home");
        // Only those of the selection.
        let id = icons(&h)[1].0;
        let e = &mut h.app.now_mut().edit;
        let first = e.doc.children(e.doc.parent(id).unwrap()).next().unwrap();
        e.pick([id, first]);
        h.frame();
        assert_eq!(h.app.design.icons.here.len(), 2);
    }

    #[test]
    fn nothing_breaks_without_a_network() {
        let gone = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        let Some(mut h) = app(&placed("home", 40), Iconify { host: format!("http://{gone}"), ..Iconify::default() }) else { return };
        open(&mut h, false);
        assert!(h.sees("In this file"), "those of the document are there all the same");
        h.type_text("star");
        h.until(|k| k.design.icons.state == super::State::Failed);
        h.frame();
        assert!(h.sees("The icons didn’t load. Check that you are online."));
        super::update(&mut h.app, super::Msg::Change("ph".into()));
        h.until(|k| !k.design.icons.changing);
        assert_eq!(names(&h), ["lucide:home"]);
    }
}
