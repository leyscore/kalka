// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Several windows of one app. The tabs are all in one row of the app, each in a window; what else a window has of its own
//! is put aside while another one is turned to. So a tab goes from one to the other as it is: nothing is copied.
use crate::layout::TOP_H;
use crate::{Kalka, code, design, export, fill, find, folder, keys, knob, link, over_field, palette, parts, people, products, proto, rail, rename, reshape, screens, shell::Pop, stage, tool_bar, top_bar};
use kalka_ui::{Asks, Cx, Opens};
use std::path::PathBuf;

/// Which window is turned to, and the others.
#[derive(Default)]
pub struct State {
    now: u32,
    /// The one before the person.
    ahead: u32,
    last: u32,
    aside: Vec<Aside>,
    /// Those that closed: their pictures are on the card still, and serve the next window.
    spare: Vec<Aside>,
    asks: Vec<Asks>,
    guest: Option<Guest>,
    /// Where the app keeps what it keeps.
    pub(crate) folder: Option<PathBuf>,
}

/// The tab of the window that is carried, while another window shows it.
#[derive(Clone, Copy)]
struct Guest {
    tab: u64,
    of: u32,
    /// The tab it came in front of.
    over: Option<u64>,
}

/// What is a window's own, but its tabs.
#[derive(Default)]
struct Aside {
    window: u32,
    /// The tab in front.
    tab: Option<u64>,
    is_home: bool,
    is_set: bool,
    pop: Option<Pop>,
    panel: Option<rail::Panel>,
    carried: Option<rail::Carried>,
    bare: bool,
    front: Option<(u64, bool)>,
    leaves: Option<(u64, f64)>,
    /// The tabs still to close, and the window with the last one.
    closes: Vec<u64>,
    asked: crate::files::Asked,
    tools: tool_bar::State,
    palette: palette::State,
    keys: keys::State,
    find: find::State,
    folder: folder::State,
    rename: rename::State,
    reshape: reshape::State,
    link: link::State,
    knob: knob::State,
    over_field: over_field::State,
    screens: screens::State,
    bar: top_bar::State,
    code: code::State,
    export: export::State,
    stage: stage::State,
    design: design::State,
    proto: proto::State,
    parts: parts::State,
    people: people::State,
    products: products::State,
    fill: fill::State,
}

impl Aside {
    /// One is put aside, the other takes its place.
    fn swap(&mut self, k: &mut Kalka) {
        macro_rules! swap {
            ($($f:ident)*) => { $(std::mem::swap(&mut self.$f, &mut k.$f);)* };
        }
        swap!(pop panel carried bare front leaves closes tools palette keys find folder rename reshape link knob over_field screens bar code export stage design proto parts people products fill);
        std::mem::swap(&mut self.asked, k.files.asked_here());
        std::mem::swap(&mut self.is_home, k.home.shown());
        std::mem::swap(&mut self.is_set, k.settings.shown())
    }
}

impl Kalka {
    /// The window that is turned to.
    pub(crate) fn window(&self) -> u32 {
        self.windows.now
    }
    /// It is the one before the person: what the app says is said there.
    pub(crate) fn is_ahead(&self) -> bool {
        self.windows.now == self.windows.ahead
    }
    /// Its tab is in another window as long as this one is carried over it.
    pub(crate) fn is_lent(&self) -> bool {
        self.windows.guest.is_some_and(|g| g.of == self.windows.now)
    }
    pub(crate) fn has_windows(&self) -> bool {
        !self.windows.aside.is_empty()
    }
    /// The tabs of this window, by their places in the row of all.
    pub(crate) fn here(&self) -> impl DoubleEndedIterator<Item = usize> + '_ {
        self.tabs.iter().enumerate().filter(|(_, t)| t.window == self.windows.now).map(|(i, _)| i)
    }
    /// Another window has this tab in front.
    pub(crate) fn is_seen_aside(&self, tab: u64) -> bool {
        self.windows.aside.iter().any(|a| a.tab == Some(tab) || a.leaves.is_some_and(|l| l.0 == tab))
    }
    fn place_of(&self, tab: Option<u64>) -> Option<usize> {
        self.tabs.iter().position(|t| Some(t.key) == tab)
    }
    pub(crate) fn go_to_window(&mut self, window: u32) {
        let was = self.windows.now;
        if window == was {
            return;
        }
        let tab = self.tabs.get(self.tab).filter(|t| t.window == was).map(|t| t.key);
        let i = self.windows.aside.iter().position(|a| a.window == window);
        let mut other = match i {
            Some(i) => self.windows.aside.swap_remove(i),
            None => self.new_aside(),
        };
        let front = other.tab;
        other.swap(self);
        (other.window, other.tab) = (was, tab);
        self.windows.aside.push(other);
        self.windows.now = window;
        self.tab = self.place_of(front).filter(|i| self.tabs[*i].window == window).or_else(|| self.here().last()).unwrap_or_default()
    }
    fn new_aside(&mut self) -> Aside {
        if let Some(a) = self.windows.spare.pop() {
            return a;
        }
        let mut a = Aside { panel: Some(rail::Panel::Layers), ..Aside::default() };
        if let Some(f) = &self.windows.folder {
            a.design.remember(f);
            a.parts.remember(f)
        }
        a
    }
    /// Does this in another window, and comes back.
    pub(crate) fn in_window<R>(&mut self, window: u32, f: impl FnOnce(&mut Kalka) -> R) -> R {
        let was = self.windows.now;
        self.go_to_window(window);
        let r = f(self);
        self.go_to_window(was);
        r
    }
    pub(crate) fn in_window_ahead<R>(&mut self, f: impl FnOnce(&mut Kalka) -> R) -> R {
        self.in_window(self.windows.ahead, f)
    }
    /// The window of this tab is turned to, and comes before the person.
    pub(crate) fn go_to_tab(&mut self, i: usize) {
        let w = self.tabs[i].window;
        if w != self.windows.now {
            self.go_to_window(w);
            self.windows.asks.push(Asks::Front(w))
        }
    }
    /// After anything: this window again, and what was asked of them all.
    pub(crate) fn back_to_window(&mut self, window: u32, cx: &mut Cx) {
        if self.windows.now == window && self.windows.asks.is_empty() {
            return;
        }
        self.go_to_window(window);
        self.windows.asks.drain(..).for_each(|a| cx.ask_window(a))
    }
    /// The tab at this place is no more in this window, or about to be: another one comes in front.
    pub(crate) fn give_way(&mut self, i: usize) {
        let next = self.here().find(|n| *n > i).or_else(|| self.here().rfind(|n| *n < i));
        self.tab = next.filter(|_| self.tab == i).unwrap_or(self.tab)
    }
    /// The last tab of this window closed. `false` when there is no other window.
    pub(crate) fn leave_window(&mut self) -> bool {
        if !self.has_windows() {
            return false;
        }
        self.windows.asks.push(Asks::Close(self.windows.now));
        true
    }

    fn next_window(&mut self) -> u32 {
        self.windows.last += 1;
        self.windows.last
    }
    pub(crate) fn new_window(&mut self) {
        let w = self.next_window();
        self.in_window(w, |k| k.go_home());
        self.windows.asks.push(Asks::Open(w, Opens::Beside))
    }
    /// A tab does not leave a window empty behind it.
    pub(crate) fn can_move_out(&self, i: usize) -> bool {
        self.tabs.get(i).is_some_and(|t| t.window == self.windows.now) && self.here().nth(1).is_some()
    }
    pub(crate) fn move_tab_out(&mut self, i: usize, how: Opens) {
        if self.can_move_out(i) {
            let w = self.next_window();
            self.take_to(i, w);
            self.windows.asks.push(Asks::Open(w, how))
        }
    }
    /// The tab is pulled out of the bar, held at this place of a window: a new one, or this one when it has no other tab.
    pub(crate) fn pull_tab(&mut self, i: usize, by: (f32, f32)) {
        if self.can_move_out(i) {
            self.move_tab_out(i, Opens::Carried(by))
        } else if self.tabs.get(i).is_some_and(|t| t.window == self.windows.now) {
            self.windows.asks.push(Asks::Carry(self.windows.now, by))
        }
    }

    /// Puts a tab in front in another window, as it is there.
    fn take_to(&mut self, i: usize, window: u32) {
        let from = self.tabs[i].window;
        if from == window {
            return;
        }
        let new = self.windows.aside.iter().all(|a| a.window != window) && window != self.windows.now;
        let (panel, bare, drafts) = self.in_window(from, |k| {
            k.tabs[i].edit.stop();
            k.give_way(i);
            k.pop = None;
            (k.panel, k.bare, k.tabs[i].path.clone().map(|p| k.folder.drafts_in(&p)).unwrap_or_default())
        });
        self.tabs[i].window = window;
        self.in_window(window, |k| {
            k.show_tab(i);
            k.pop = None;
            k.folder.drafts.extend(drafts);
            // It looks as the one it comes from.
            if new {
                (k.panel, k.bare) = (panel, bare)
            }
        })
    }
    /// Puts it before the first tab of its window whose middle is after this place.
    pub(crate) fn put_at(&mut self, i: usize, x: f32) {
        let (key, w) = (self.tabs[i].key, self.tabs[i].window);
        let before = self.in_window(w, |k| k.bar.after(x, key));
        let front = self.tabs.get(self.tab).map(|t| t.key);
        let t = self.tabs.remove(i);
        let at = self.place_of(before).or_else(|| self.tabs.iter().rposition(|t| t.window == w).map(|n| n + 1)).unwrap_or(self.tabs.len());
        self.tabs.insert(at, t);
        self.tab = self.place_of(front).unwrap_or_default()
    }
    /// A window with one tab is over another one: over its row of tabs, the tab is one of them.
    fn carry(&mut self, window: u32, on: Option<(u32, (f32, f32))>, done: bool) -> bool {
        let guest = self.windows.guest.filter(|g| g.of == window);
        let mut own = self.tabs.iter().filter(|t| t.window == window);
        let tab = guest.map(|g| g.tab).or(match (own.next(), own.next()) {
            (Some(t), None) => Some(t.key),
            _ => None,
        });
        let Some(i) = self.place_of(tab) else {
            self.windows.guest = None;
            return false;
        };
        // A question there is answered first.
        let to = on.filter(|(w, (_, y))| *y < TOP_H + 10.0 && self.in_window(*w, |k| !k.files.is_asking() && !k.welcome.is_open()));
        let home = to.map_or(window, |t| t.0);
        let was = self.tabs[i].window;
        if was != home {
            let over = self.windows.guest.take().and_then(|g| g.over);
            if home != window {
                let over = self.in_window(home, |k| (!k.is_home()).then(|| k.now().key));
                self.windows.guest = Some(Guest { tab: self.tabs[i].key, of: window, over })
            }
            self.take_to(i, home);
            // It was only there in passing.
            if was != window {
                self.in_window(was, |k| match k.place_of(over) {
                    Some(n) => k.tab = n,
                    None => k.go_home(),
                })
            }
        }
        if let (Some((_, (x, _))), Some(i)) = (to, self.place_of(tab)) {
            self.put_at(i, x)
        }
        if done {
            self.windows.guest = None;
            if home != window {
                self.windows.asks.extend([Asks::Front(home), Asks::Close(window)])
            }
        }
        home != window
    }
    pub(crate) fn window_carried(&mut self, window: u32, on: Option<(u32, (f32, f32))>, done: bool, cx: &mut Cx) -> bool {
        let here = self.windows.now;
        let taken = self.carry(window, on, done);
        self.back_to_window(here, cx);
        taken
    }
    pub(crate) fn window_fronted(&mut self, window: u32) {
        self.windows.ahead = window
    }
    pub(crate) fn window_gone(&mut self, window: u32) {
        let w = &mut self.windows;
        w.guest = w.guest.filter(|g| g.of != window);
        if w.now == window {
            return;
        }
        if w.ahead == window {
            w.ahead = w.now
        }
        if let Some(i) = w.aside.iter().position(|a| a.window == window) {
            let mut a = w.aside.swap_remove(i);
            self.stage.gone.append(&mut a.stage.gone);
            (a.tab, a.pop, a.carried, a.front, a.leaves, a.is_home, a.is_set) = (None, None, None, None, None, false, false);
            (a.closes, a.asked) = Default::default();
            self.windows.spare.push(a)
        }
        // None is lost, whatever happened.
        let now = self.windows.now;
        self.tabs.iter_mut().filter(|t| t.window == window).for_each(|t| t.window = now)
    }

    /// The person closes this window, and not the app: its tabs close one after the other, each asking what it has to.
    pub(crate) fn close_window(&mut self, cx: &mut Cx) -> bool {
        self.closes = self.here().map(|i| self.tabs[i].key).collect();
        self.go_on_closing(cx);
        self.here().next().is_none()
    }
    pub(crate) fn go_on_closing(&mut self, cx: &mut Cx) {
        while !self.closes.is_empty() && !self.files.is_asking() {
            let tab = self.closes.pop();
            if let Some(i) = self.place_of(tab) {
                self.close_tab(i, cx)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::Kalka;
    use crate::state::Tab;
    use kalka_ui::{App, Asks, Button, Event, Harness, Key, Mods, Opens};
    use std::sync::Arc;

    fn tab(name: &str) -> Tab {
        let mut d = kalka_files::blank();
        d.name = name.into();
        kalka_files::add_artboard(&mut d, 0, "Board", (0.0, 0.0, 300.0, 300.0));
        Tab::new(d, None)
    }
    /// Three tabs in one window, the second changed.
    fn three() -> Harness<Kalka> {
        let mut k = Kalka::new(Arc::new(|| ()));
        ["First", "Second", "Third"].iter().for_each(|n| k.add(tab(n)));
        k.show_tab(1);
        let mut h = Harness::new(k, 1440.0, 900.0);
        let b = h.app.now().edit.doc.pages()[0].body;
        let b = h.app.now().edit.doc.children(b).next().unwrap();
        h.app.now_mut().edit.pick([b]);
        h.key(Key::Delete, Mods::NONE);
        assert!(h.app.now().edit.doc.can_undo());
        h
    }
    fn names(k: &Kalka) -> Vec<String> {
        k.here().map(|i| k.tabs[i].name()).collect()
    }
    /// Goes to another window, as the runner does.
    fn turn(h: &mut Harness<Kalka>, to: u32) {
        h.app.turn_to(to);
        h.app.fronted(to);
        h.frame()
    }
    fn place(h: &Harness<Kalka>, name: &str) -> (f32, f32) {
        let r = h.find(name).unwrap();
        (r.x + r.w / 2.0, r.y + r.h / 2.0)
    }

    #[test]
    fn a_tab_is_pulled_out_as_it_is_and_comes_back() {
        let mut h = three();
        let (x, y) = place(&h, "Second");
        h.move_to(x, y);
        h.event(Event::Down(Button::Left));
        h.move_to(x + 4.0, y + 20.0);
        assert!(h.host.windows_asked().is_empty(), "still in the bar");
        h.move_to(x + 4.0, y + 80.0);
        let asked = h.host.windows_asked();
        let [Asks::Open(1, Opens::Carried(by))] = asked[..] else { panic!("{asked:?}") };
        assert!((by.0 - x).abs() < 1.0 && (by.1 - y).abs() < 1.0, "{by:?}");
        h.event(Event::Up(Button::Left));
        assert_eq!((names(&h.app), h.app.now().name()), (vec!["First".to_string(), "Third".into()], "Third".into()));
        assert!(h.sees("First") && !h.sees("Second"));
        turn(&mut h, 1);
        assert!(names(&h.app) == ["Second"] && h.sees("Second") && !h.sees("First") && !h.app.is_home());
        assert!(h.app.now().edit.doc.can_undo() && !h.app.now().edit.doc.is_saved(), "its changes and its steps");
        h.key(Key::Char('z'), Mods::CMD);
        assert!(h.app.now().edit.doc.can_redo());
        // Carried over the bar of the first one, it is between its two tabs, and out of it again.
        let at = {
            turn(&mut h, 0);
            place(&h, "Third").0 - 20.0
        };
        assert!(h.app.carried(1, Some((0, (at, 20.0))), false, &mut h.host.cx()));
        assert_eq!((names(&h.app), h.app.now().name()), (vec!["First".to_string(), "Second".into(), "Third".into()], "Second".into()));
        h.frame();
        assert!(!h.app.carried(1, Some((0, (at, 300.0))), false, &mut h.host.cx()));
        assert_eq!((names(&h.app), h.app.now().name()), (vec!["First".to_string(), "Third".into()], "Third".into()));
        // Let go there, the window it had closes.
        assert!(h.app.carried(1, Some((0, (at, 20.0))), true, &mut h.host.cx()));
        assert_eq!(h.host.windows_asked(), [Asks::Front(0), Asks::Close(1)]);
        h.app.gone(1);
        assert!(names(&h.app) == ["First", "Second", "Third"] && !h.app.has_windows() && h.app.now().edit.doc.can_redo());
    }

    #[test]
    fn a_window_with_one_tab_is_carried_itself() {
        let mut k = Kalka::new(Arc::new(|| ()));
        k.add(tab("First"));
        let mut h = Harness::new(k, 1440.0, 900.0);
        let (x, y) = place(&h, "First");
        h.move_to(x, y);
        h.event(Event::Down(Button::Left));
        h.move_to(x, y + 90.0);
        assert!(matches!(h.host.windows_asked()[..], [Asks::Carry(0, _)]));
        assert!(!h.app.can_move_out(0) && !h.app.carried(0, None, true, &mut h.host.cx()));
        assert_eq!(names(&h.app), ["First"])
    }

    #[test]
    fn each_window_has_its_own_panels_and_closes_alone() {
        let mut h = three();
        h.app.move_tab_out(0, Opens::Beside);
        h.app.back_to_window(0, &mut h.host.cx());
        assert_eq!(h.host.windows_asked(), [Asks::Open(1, Opens::Beside)]);
        h.app.panel = None;
        h.app.pop = Some(crate::shell::Pop::App);
        turn(&mut h, 1);
        assert!(h.app.panel.is_some() && h.app.pop.is_none() && h.app.now().name() == "First");
        // Closing it asks for what would be lost, and leaves the other one as it is.
        h.app.now_mut().edit.doc.mark_unsaved();
        assert!(!h.app.closing(&mut h.host.cx()) && h.app.files.is_asking());
        h.frame();
        assert!(h.sees("Close without saving"));
        turn(&mut h, 0);
        assert!(!h.app.files.is_asking() && names(&h.app) == ["Second", "Third"]);
        turn(&mut h, 1);
        h.click_text("Close without saving");
        assert_eq!(h.host.windows_asked(), [Asks::Close(1)]);
        h.app.turn_to(0);
        h.app.gone(1);
        assert_eq!((h.app.tabs.len(), names(&h.app).len()), (2, 2));
        // The last one is the app: its last tab closed, there is Home.
        h.app.tabs.iter_mut().for_each(|t| t.edit.doc.mark_saved());
        for _ in 0..2 {
            h.app.close_tab(0, &mut h.host.cx())
        }
        assert!(h.app.is_home() && h.host.windows_asked().is_empty());
        h.app.new_window();
        turn(&mut h, 2);
        assert!(h.app.is_home())
    }
}
