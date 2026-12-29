// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Design issues: what `kalka_lint` finds, page by page, as the document changes.
//!
//! A check waits until the edits rest. It is made a little at each frame, on the page on screen first; the
//! other pages are laid out by a thread of their own.
//!
//! - `panel`: the issues by rule. `marks`: on the canvas, the layers and the pages.
use super::Pick;
use crate::shell::Pop;
use crate::{Kalka, Tab};
use kalka_canvas::{Canvas, Load, STACK, Shot, Wake};
use kalka_doc::{Change, Cursor, Doc, Id, name};
use kalka_edit::Sight;
use kalka_lint::{Fix, Found, Issue, Level, Mend, Preset, Rule, Setup, Walk};
use kalka_style::Place;
use kalka_ui::{Cx, Rect};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, TryRecvError, channel};
use kalka_here::Instant;
use std::time::Duration;

pub(crate) mod marks;
pub(crate) mod panel;

/// How long the edits rest before a check, in seconds.
const REST: f64 = 0.4;
/// How long a frame may spend on one.
const BUDGET: Duration = Duration::from_millis(4);
/// More changes than this are not looked at one by one.
const MANY: usize = 400;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Scope {
    #[default]
    Page,
    Selection,
    Document,
}

/// An issue, by its page and its place among those of the page.
pub type At = (usize, usize);

#[derive(Clone, Debug)]
pub enum Msg {
    Scope(Scope),
    /// Shows or hides the errors, the warnings or the hints.
    Level(usize),
    ShowAll,
    Fold(Rule),
    Over(At, bool),
    Open(At),
    Mend(At),
    MendRule(Rule),
    MendAll,
    TurnOff(Rule),
    /// All the rules turned off.
    TurnOn,
    Preset(Preset),
}

/// Where layers are, from a canvas or from a page laid out for this.
#[derive(Default)]
pub(super) struct Laid(HashMap<Id, Rect>);
impl Laid {
    pub fn place(&self, id: Id) -> Option<kalka_style::Place> {
        self.0.get(&id).map(|r| kalka_style::Place { x: r.x, y: r.y, w: r.w, h: r.h })
    }
    pub fn of(c: &Canvas) -> Laid {
        let mut m = HashMap::new();
        for (b, r) in c.boards() {
            m.extend(c.layers(b).iter().map(|l| (l.id, l.rect.moved(r.x, r.y))));
            m.insert(b, r);
        }
        Laid(m)
    }
}
impl Sight for Laid {
    fn rect_of(&self, _: &Doc, id: Id) -> Option<Rect> {
        self.0.get(&id).copied()
    }
    fn hits(&self, _: f32, _: f32, _: f32) -> Vec<Id> {
        vec![]
    }
    fn boards(&self) -> Vec<(Id, Rect)> {
        vec![]
    }
    fn layers_of(&self, _: Id) -> Vec<(Id, Rect)> {
        vec![]
    }
}

/// What is known of a page.
struct Sheet {
    body: Id,
    /// Goes up when the page changes; the one its issues are of.
    turn: u64,
    checked: Option<u64>,
    issues: Vec<Issue>,
    /// The layers with an error or a warning, and what shows of them on the canvas.
    spots: Vec<marks::Spot>,
    /// Those layers, `true`, and the ones that hold them.
    flags: HashMap<Id, (Level, bool)>,
}
impl Sheet {
    fn is_stale(&self) -> bool {
        self.checked != Some(self.turn)
    }
}

/// A check under way.
struct Going {
    page: usize,
    walk: Walk,
    laid: Laid,
}

/// A line of the panel.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Row {
    /// By its place among `Listed::rules`.
    Rule(usize),
    Issue(At),
}
/// What the panel shows.
#[derive(Default)]
struct Listed {
    counts: [usize; 3],
    rules: Vec<Found>,
    rows: Vec<Row>,
    /// How many can be mended at once, for each of `rules`.
    safe: Vec<usize>,
    /// The issues the rules speak of by their places.
    all: Vec<At>,
}

#[derive(Default)]
pub struct Lint {
    sheets: Vec<Sheet>,
    /// The document they are of, and how far it was followed.
    of: u64,
    cursor: Cursor,
    setup: Setup,
    /// When it last changed.
    moved: f64,
    /// The next check does not wait.
    now: bool,
    going: Option<Going>,
    laying: Option<(usize, u64, Receiver<Laid>)>,
    // ---- the panel
    pub(super) scope: Scope,
    shut: [bool; 3],
    folds: HashMap<Rule, bool>,
    listed: Listed,
    /// What is listed is no longer what there is.
    late: bool,
    page: usize,
    picked: Vec<Id>,
    /// The line to bring in sight, and how many were.
    show: Option<(usize, u64)>,
    reveal: Option<Id>,
    /// The issue under the pointer in the panel.
    over: Option<At>,
    marks: marks::State,
}

impl Lint {
    fn issue(&self, at: At) -> Option<&Issue> {
        self.sheets.get(at.0)?.issues.get(at.1)
    }
    fn is_unfolded(&self, r: Rule, level: Level) -> bool {
        self.folds.get(&r).copied().unwrap_or(level != Level::Info)
    }
    /// The page was never checked, or one of those the panel speaks of.
    fn is_checking(&self) -> bool {
        match self.scope {
            Scope::Document => self.sheets.iter().any(|s| s.checked.is_none()),
            _ => self.sheets.get(self.page).is_none_or(|s| s.checked.is_none()),
        }
    }

    /// Finds which pages changed.
    fn note(&mut self, d: &Doc, now: f64) {
        let pages: Vec<Id> = d.pages().iter().map(|p| p.body).collect();
        if !self.sheets.iter().map(|s| s.body).eq(pages.iter().copied()) {
            let mut old: HashMap<Id, Sheet> = self.sheets.drain(..).map(|s| (s.body, s)).collect();
            self.sheets = pages.into_iter().map(|body| old.remove(&body).unwrap_or(Sheet { body, turn: 0, checked: None, issues: vec![], spots: vec![], flags: HashMap::new() })).collect();
            (self.going, self.laying, self.late) = (None, None, true)
        }
        let all = d.changes_since(self.cursor);
        if all.is_empty() {
            return;
        }
        self.moved = now;
        // A variable or a component counts on every page.
        let everywhere = |id: Id| d.up(id).any(|i| matches!(d.attr(i, name::KALKA_TYPE), "component" | "component-set"));
        let mut touched = Some(HashSet::new());
        if all.len() > MANY {
            touched = None
        }
        for c in all.iter().take_while(|_| all.len() <= MANY) {
            let id = match *c {
                Change::Attr(id, _) | Change::Text(id) | Change::Placed(id) => id,
                Change::Inserted { parent, .. } | Change::Removed { parent, .. } => parent,
                Change::Pages | Change::TextFile | Change::All => {
                    touched = None;
                    break;
                }
            };
            if !d.has(id) {
                continue;
            }
            if everywhere(id) {
                touched = None;
                break;
            }
            if let Some(t) = &mut touched {
                t.extend(d.page_of(id))
            }
        }
        for (i, s) in self.sheets.iter_mut().enumerate() {
            if touched.as_ref().is_none_or(|t| t.contains(&i)) {
                s.turn += 1;
                if self.going.as_ref().is_some_and(|g| g.page == i) {
                    self.going = None
                }
            }
        }
        self.cursor = d.cursor();
    }

    /// Keeps what a check found.
    fn hold(&mut self, d: &Doc, g: Going) {
        let s = &mut self.sheets[g.page];
        s.issues = g.walk.end();
        s.checked = Some(s.turn);
        s.spots = marks::spots(d, &g.laid, &s.issues);
        s.flags = marks::flags(d, &s.issues);
        self.marks.forget();
        self.over = None;
        self.late = true
    }

    /// Lists what the panel shows.
    fn list(&mut self, d: &Doc) {
        let mut all: Vec<At> = vec![];
        let picked: HashSet<Id> = self.picked.iter().copied().collect();
        for (p, s) in self.sheets.iter().enumerate() {
            if self.scope != Scope::Document && p != self.page {
                continue;
            }
            for (i, x) in s.issues.iter().enumerate() {
                if self.scope != Scope::Selection || d.has(x.node) && d.up(x.node).any(|i| picked.contains(&i)) {
                    all.push((p, i))
                }
            }
        }
        let of = |a: &At| &self.sheets[a.0].issues[a.1];
        let rules = kalka_lint::by_rule(all.iter().map(of), |i| !self.shut[i.level as usize]);
        let mut rows = vec![];
        for (n, r) in rules.iter().enumerate() {
            rows.push(Row::Rule(n));
            if self.is_unfolded(r.rule, r.level) {
                rows.extend(r.at.iter().map(|i| Row::Issue(all[*i])))
            }
        }
        let safe = rules.iter().map(|r| r.at.iter().filter(|i| of(&all[**i]).fix.is_some()).count()).collect();
        let counts = kalka_lint::count(all.iter().map(of));
        if let Some(id) = self.reveal.take()
            && let Some(at) = rows.iter().position(|r| matches!(r, Row::Issue(a) if of(a).node == id))
        {
            self.show = Some((at, self.show.map_or(1, |s| s.1 + 1)))
        }
        self.listed = Listed { counts, rules, rows, safe, all };
        self.late = false
    }

    /// What can be mended at once, of a rule or of all those listed.
    fn safe(&self, only: Option<Rule>) -> Vec<Mend> {
        let of = self.listed.rules.iter().filter(|r| only.is_none_or(|o| o == r.rule)).flat_map(|r| &r.at);
        kalka_lint::safe_mends(of.filter_map(|i| self.issue(*self.listed.all.get(*i)?)))
    }
}

/// Lays the artboards of a page out on a thread, which wakes the window.
fn lay(tab: &Tab, body: Id, wake: &Wake) -> Option<Receiver<Laid>> {
    let d = &tab.edit.doc;
    let files = tab.files.clone();
    let load: Load = Arc::new(move |f| files.data(f));
    let shots: Vec<_> = d.layers(body).map(|b| (d.place(b), Shot::at(d, b, load.clone()))).collect();
    let (tell, got) = channel();
    let wake = wake.clone();
    let work = move || {
        let mut m = HashMap::new();
        for ((x, y), s) in shots {
            m.extend(s.open().layers().iter().map(|l| (l.id, l.rect.moved(x, y))))
        }
        let _ = tell.send(Laid(m));
        wake()
    };
    kalka_here::thread::Builder::new().stack_size(STACK).spawn(work).ok()?;
    Some(got)
}

pub(crate) fn setup(p: &kalka_prefs::Prefs) -> Setup {
    Setup { preset: Preset::named(&p.issue_rules), off: p.issue_rules_off.iter().filter_map(|r| Rule::named(r)).collect(), only: vec![] }
}

impl Kalka {
    /// The issues are marked on the design. Not on the one behind the first questions, which is ours.
    pub(crate) fn marks_issues(&self) -> bool {
        self.own.prefs.issue_marks && !self.welcome.is_open()
    }
    /// Before each frame: what changed is checked again, when someone looks at the issues.
    pub(crate) fn follow_lint(&mut self, cx: &mut Cx) {
        let marked = self.marks_issues();
        let open = self.panel == Some(crate::rail::Panel::Lint);
        if !marked && !open {
            return;
        }
        let tab = &self.tabs[self.tab];
        let (e, d, l) = (&tab.edit, &tab.edit.doc, &mut self.parts.lint);
        let now = cx.time();
        if l.of != tab.care.id {
            let kept = std::mem::take(l);
            *l = Lint { of: tab.care.id, scope: kept.scope, shut: kept.shut, folds: kept.folds, now: true, ..Lint::default() }
        }
        let wanted = setup(&self.own.prefs);
        if l.setup != wanted {
            l.setup = wanted;
            l.sheets.iter_mut().for_each(|s| s.turn += 1);
            (l.going, l.now) = (None, true)
        }
        l.note(d, now);
        if l.page != e.page {
            (l.page, l.late, l.over) = (e.page, true, None)
        }
        if l.scope == Scope::Selection && l.picked != e.picked() {
            (l.picked, l.late) = (e.picked().to_vec(), true)
        }
        if let Some((page, turn, from)) = &l.laying {
            match from.try_recv() {
                // A page that could not be laid out is judged by what its layers say.
                r @ (Ok(_) | Err(TryRecvError::Disconnected)) => {
                    let (page, turn) = (*page, *turn);
                    l.laying = None;
                    if l.sheets[page].turn == turn && l.going.is_none() {
                        l.going = Some(Going { page, walk: Walk::new(d, l.sheets[page].body, &l.setup), laid: r.unwrap_or_default() })
                    }
                }
                Err(TryRecvError::Empty) => {}
            }
        }
        if l.going.is_none() && !d.is_editing() {
            let rests = now - l.moved;
            let here = l.sheets.get(l.page).filter(|s| s.is_stale());
            let new = here.is_some_and(|s| s.checked.is_none());
            if here.is_some() || l.laying.is_none() && (marked || l.scope == Scope::Document) && l.sheets.iter().any(Sheet::is_stale) {
                if rests < REST && !l.now && !new {
                    cx.again_in((REST - rests) as f32 + 0.01)
                } else if let Some(s) = here {
                    if let Some(c) = tab.canvas.as_ref().filter(|c| !c.is_busy() && !c.is_waiting()) {
                        l.going = Some(Going { page: l.page, walk: Walk::new(d, s.body, &l.setup), laid: Laid::of(c) });
                        l.now = false
                    }
                } else if let Some(i) = l.sheets.iter().position(Sheet::is_stale) {
                    match lay(tab, l.sheets[i].body, &self.wake) {
                        Some(from) => l.laying = Some((i, l.sheets[i].turn, from)),
                        None => l.sheets[i].checked = Some(l.sheets[i].turn),
                    }
                }
            }
        }
        if let Some(mut g) = l.going.take() {
            let start = Instant::now();
            let place = |id: Id| g.laid.frame_of(d, id).map(|f| Place { x: f.r.x, y: f.r.y, w: f.r.w, h: f.r.h });
            if g.walk.go(d, &place, || start.elapsed() < BUDGET) {
                l.hold(d, g);
                // Another page may wait for its turn.
                cx.again_in(0.0)
            } else {
                l.going = Some(g);
                cx.again_in(0.0)
            }
        }
        if l.late {
            l.list(d)
        }
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    let l = &mut k.parts.lint;
    l.late = true;
    match m {
        Msg::Scope(s) => (l.scope, l.picked) = (s, k.tabs[k.tab].edit.picked().to_vec()),
        Msg::Level(i) => l.shut[i] = !l.shut[i],
        Msg::ShowAll => l.shut = [false; 3],
        Msg::Fold(r) => {
            if let Some(f) = l.listed.rules.iter().find(|f| f.rule == r) {
                let on = l.is_unfolded(r, f.level);
                l.folds.insert(r, !on);
            }
        }
        Msg::Over(at, true) => l.over = Some(at),
        Msg::Over(at, false) => {
            if l.over == Some(at) {
                l.over = None
            }
        }
        Msg::Open(at) => {
            if let Some(id) = l.issue(at).map(|i| i.node) {
                k.now_mut().edit.end_typing();
                super::deeds::show(k, id)
            }
        }
        Msg::Mend(at) => {
            let one: Option<(Id, Fix)> = l.issue(at).and_then(|i| Some((i.node, i.best()?.clone())));
            mend(k, one.into_iter().map(|(node, fix)| Mend { node, fix }).collect())
        }
        Msg::MendRule(r) => {
            let all = l.safe(Some(r));
            mend(k, all)
        }
        Msg::MendAll => {
            let all = l.safe(None);
            mend(k, all)
        }
        Msg::TurnOff(r) => {
            k.pop = None;
            k.own.prefs.set(|p| p.issue_rules_off.push(r.id().into()))
        }
        Msg::TurnOn => {
            k.pop = None;
            k.own.prefs.set(|p| p.issue_rules_off.clear())
        }
        Msg::Preset(x) => {
            k.pop = None;
            k.own.prefs.set(|p| p.issue_rules = x.id().into())
        }
    }
}

fn mend(k: &mut Kalka, all: Vec<Mend>) {
    if matches!(k.pop, Some(Pop::Parts(Pick::Rule(_)))) {
        k.pop = None
    }
    if all.is_empty() {
        return;
    }
    let e = &mut k.now_mut().edit;
    e.end_typing();
    let mut swaps = HashMap::new();
    let done = kalka_lint::mend(&mut e.doc, &all, |old, new| {
        swaps.insert(old, new);
    });
    if !swaps.is_empty() {
        let picked: Vec<Id> = e.picked().iter().map(|i| swaps.get(i).copied().unwrap_or(*i)).collect();
        e.pick(picked)
    }
    if done > 0 {
        k.parts.lint.now = true
    }
}
