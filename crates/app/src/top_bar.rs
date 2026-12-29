// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::layout::{GAP, TOP_H, isle};
use crate::shell::{Pop, tip_of};
use crate::{Command, Kalka, bell, build, commands, home, layout, people, t};
use kalka_gfx::Path;

use std::cell::{Cell, RefCell};
use std::f32::consts::FRAC_PI_2;
use kalka_ui::theme::*;
use kalka_ui::{Act, Align, Button, Cx, Enter, Float, Field, Frame, Ink, Icon, Item, Opens, Pointer, Rect, Ui, bx, txt};

#[derive(Clone, Debug)]
pub enum Msg {
    Show(usize),
    Close(usize),
    /// A zoom typed, `150%`.
    Zoom(String),
    /// The row of tabs, by one tab.
    Scroll(bool),
    CloseOthers(usize),
    MoveOut(usize),
    /// Along the bar, to this place of the window.
    Slide(usize, f32),
    /// Out of the bar, held at this place of a window.
    Pull(usize, (f32, f32)),
    /// From a page of a browser, to the page that gives the app.
    GetApp,
    LogIn,
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        Msg::Show(i) => k.show_tab(i),
        Msg::Close(i) => {
            k.pop = None;
            k.close_tab(i, cx)
        }
        Msg::Zoom(s) => {
            if let Ok(z) = s.trim().trim_end_matches('%').trim().replace(',', ".").parse::<f32>()
                && z.is_finite()
                && z > 0.0
            {
                let calm = k.moves_nothing();
                k.now_mut().fly(cx, calm, crate::fly::TAKES, |t| t.edit.zoom_to(z / 100.0))
            }
            k.pop = None
        }
        Msg::Scroll(on) => {
            let r = &k.bar;
            r.from.set(if on { r.from.get() + 1 } else { r.from.get().saturating_sub(1) })
        }
        Msg::MoveOut(i) => {
            k.pop = None;
            k.move_tab_out(i, Opens::Beside)
        }
        Msg::Slide(i, x) => k.put_at(i, x),
        Msg::Pull(i, by) => k.pull_tab(i, by),
        Msg::GetApp => {
            (k.browse)("https://kalka.design/#download");
        }
        Msg::LogIn => {
            (k.browse)(CLOUD);
        }
        Msg::CloseOthers(i) => {
            k.pop = None;
            for n in k.here().filter(|n| *n != i).collect::<Vec<_>>().into_iter().rev() {
                k.close_tab(n, cx);
                // One question at a time.
                if k.files.is_asking() {
                    break;
                }
            }
        }
    }
}

/// The row of tabs, as wide as they are until there is no room left; then it scrolls.
#[derive(Default)]
pub struct State {
    /// The first tab in sight.
    from: Cell<usize>,
    /// The tab in front, how many there were and their room, when it was last brought in sight.
    seen: Cell<(usize, usize, i32)>,
    /// Where the tab in front begins and ends as it is drawn, and where it was to begin.
    front: Cell<(f32, f32)>,
    was: Cell<f32>,
    /// How wide what acts on the document was, in the last frame.
    acts: Cell<f32>,
    /// Where the tabs in sight are: their keys, where each begins and how wide it is.
    places: RefCell<Vec<(u64, f32, f32)>>,
}

impl State {
    /// The first tab whose middle is after this place, other than this one.
    pub(crate) fn after(&self, x: f32, but: u64) -> Option<u64> {
        self.places.borrow().iter().find(|p| p.0 != but && p.1 + p.2 / 2.0 > x).map(|p| p.0)
    }
}

/// How far from the bar a tab is pulled out of it.
const OUT: f32 = 24.0;

/// Where one signs in to Kalka Cloud: the address the site gives.
const CLOUD: &str = "https://app.kalka.design/console";
const TAB_W: (f32, f32) = (96.0, 224.0);
/// Between two tabs, where a fine line parts them.
const TAB_GAP: f32 = 6.0;
/// The narrowest a tab gets when there are many, the one in front, and under what it has no cross of its own.
const TAB_LEAST: f32 = 72.0;
const TAB_FRONT: f32 = 128.0;
const TAB_NARROW: f32 = 120.0;
/// The menu, home and what is around them.
const LEAD: f32 = 90.0;
/// A step back and one forward, and how far they are from the two sides.
const STEPS: f32 = BESIDE + 58.0;
/// What goes from the design to the site.
const SWITCH: f32 = build::SWITCH.0;
const BESIDE: f32 = 8.0;
/// What makes a new tab, then the other end of the bar.
const NEW: f32 = 47.0;
const END: f32 = 300.0;
/// Under this, the bar of a site leaves out what can be had elsewhere: its zoom, and the way out of a review.
const TIGHT: f32 = 1000.0;
/// The two arrows.
const ARROWS: f32 = 56.0;

/// How wide each tab is: the widest give way first, all down to the same, and the one in front stays read.
fn fitted(wide: &[f32], room: f32, front: usize) -> Vec<f32> {
    let least = |i: usize| if i == front { TAB_FRONT.min(wide[i]) } else { TAB_LEAST };
    let at = |most: f32| (0..wide.len()).map(|i| wide[i].min(most.max(least(i)))).collect::<Vec<_>>();
    let long = |all: &[f32]| all.iter().map(|w| w + TAB_GAP).sum::<f32>() - TAB_GAP;
    let (mut low, mut high) = (TAB_LEAST, TAB_W.1);
    if long(&at(high)) <= room {
        return wide.to_vec();
    }
    for _ in 0..12 {
        let mid = (low + high) / 2.0;
        if long(&at(mid)) <= room { low = mid } else { high = mid }
    }
    at((low + 0.1).floor())
}

/// The tabs in sight, from the first one wanted. `reveal` is one to bring in sight.
fn in_sight(wide: &[f32], room: f32, from: usize, reveal: Option<usize>) -> (usize, usize) {
    let long = |a: usize, b: usize| wide[a..b].iter().map(|w| w + TAB_GAP).sum::<f32>() - TAB_GAP;
    let n = wide.len();
    let mut last = 0;
    while last + 1 < n && long(last, n) > room {
        last += 1
    }
    let mut from = from.min(last);
    if let Some(i) = reveal {
        from = from.min(i);
        while from < i && long(from, i + 1) > room {
            from += 1
        }
    }
    let mut to = from;
    while to < n && long(from, to + 1) <= room {
        to += 1
    }
    (from, to.max(from + 1).min(n))
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    ui.row("top", bx().fill_w().h(TOP_H).mid().pads(first(ui), 0.0, last(ui), 0.0), |ui| {
        start(k, ui);
        if k.playing().is_none() {
            ui.push();
            end(k, ui)
        }
    });
}
/// Where the bar begins, after the round buttons of a Mac.
fn first<M: Clone>(ui: &Ui<M>) -> f32 {
    (ui.frame_buttons().0 + 10.0).max(14.0)
}
/// What it leaves at its end, for the buttons of the window.
fn last<M: Clone>(ui: &Ui<M>) -> f32 {
    ui.frame_buttons().1 + 12.0
}

/// The window's own buttons, on Windows and Linux: over any screen, in an island on the wide canvas.
pub fn frame(k: &Kalka, ui: &mut Ui<crate::Msg>) {
    let (w, wide) = (ui.window().0, ui.frame_buttons().1);
    if wide == 0.0 {
        return;
    }
    let free = over_canvas(k);
    let look = if free { isle(BAR).size(wide, 40.0).float(Float::At(w - wide - GAP, GAP)) } else { bx().size(wide, TOP_H).float(Float::At(w - wide, 0.0)) };
    ui.row("frame", look, |ui| {
        for (key, what, words) in [("small", Frame::Minimise, "Minimise"), ("large", Frame::Zoom, "Maximise"), ("close", Frame::Close, "Close")] {
            let red = what == Frame::Close;
            ui.row(key, bx().w(wide / 3.0).fill_h().center().hover(if red { DANGER } else { FIELD }), |ui| {
                let ink = if red && ui.hot() { Ink::WHITE } else { INK_MUTED };
                match what {
                    Frame::Minimise => _ = ui.rect("line", bx().size(10.0, 1.0).bg(ink)),
                    Frame::Zoom => _ = ui.rect("box", bx().size(10.0, 10.0).round(2.0).border(ink)),
                    _ => _ = ui.icon(Icon::Close, 14.0, ink),
                }
            })
            .asks_window(what)
            .tip(t(words), "");
        }
    });
}

/// The canvas goes up to the edge of the window: there is no bar to take it by.
fn over_canvas(k: &Kalka) -> bool {
    !k.settings.is_open() && !k.welcome.is_open() && !k.is_home() && k.playing().is_none() && (k.bare || k.is_wide())
}

/// What takes the window where the canvas has all of it: the line along its top, and a handle in the middle
/// that grows as the pointer comes.
fn handle(ui: &mut Ui<crate::Msg>) {
    let w = ui.window().0;
    ui.rect("edge", bx().size(w, GAP).float(Float::At(0.0, 0.0))).holds_window(GAP);
    ui.row("handle", bx().size(200.0, 22.0).justify(Align::Center).pads(0.0, 3.0, 0.0, 0.0).float(Float::At((w / 2.0 - 100.0).round(), 0.0)), |ui| {
        let near = ui.hot();
        let on = ui.ease("near", if near { 1.0 } else { 0.0 }, 0.22);
        ui.rect("bar", bx().size(40.0 + 40.0 * on, 4.0 + on).round(3.0).bg(INK.fade(0.22 + 0.4 * on)));
    })
    .holds_window(22.0)
    .cursor(kalka_ui::Cursor::Grab)
    .tip(t("Drag to move the window"), "");
}
/// The bar in two islands: the menu and the documents, then what acts on the one on screen.
pub fn isles<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let w = ui.window().0;
    let (first, last) = ui.frame_buttons();
    handle(ui);
    ui.row("top", bx().w(w).pads(if first > 0.0 { first + 10.0 } else { GAP }, GAP, if last > 0.0 { last + GAP * 2.0 } else { GAP }, 0.0).float(Float::At(0.0, 0.0)), |ui| {
        ui.row("start", isle(BAR).enter(Enter::From(0.0, -14.0, 0.0)).h(40.0).mid().pads(6.0, 0.0, 4.0, 0.0), |ui| start(k, ui)).holds_window(40.0);
        ui.push();
        ui.row("end", isle(BAR).enter(Enter::From(0.0, -14.0, 0.03)).h(40.0).mid().pads(6.0, 0.0, 5.0, 0.0), |ui| end(k, ui)).holds_window(40.0);
    });
}
/// What is left with the canvas alone: the document's name and the way back.
pub fn pill<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    handle(ui);
    let x = if ui.frame_buttons().0 > 0.0 { ui.frame_buttons().0 + 14.0 } else { 28.0 };
    let y = if ui.frame_buttons().0 > 0.0 { GAP } else { 28.0 };
    ui.row("pill", kalka_ui::sheet().h(38.0).mid().gap(8.0).pads(8.0, 0.0, 7.0, 0.0).float(Float::At(x, y)), |ui| {
        ui.tile(24.0);
        ui.text(k.now().name(), txt(13.0));
        ui.small_button("show", Icon::SidebarLeft, false, crate::Msg::Do(Command::Bare)).tip(tip_of(Command::Bare).0, tip_of(Command::Bare).1);
    })
    .holds_window(38.0);
}

/// The bar over Home, where there is no document to act on.
pub fn home<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    ui.row("top", bx().fill_w().h(TOP_H).mid().pads(first(ui), 0.0, last(ui), 0.0), |ui| {
        start(k, ui);
        if k.bell.shows(k) {
            ui.push();
            bell::view(k, ui);
            ui.space(6.0)
        }
    });
}

/// The menu, home, the two sides, the last steps, then the documents alone; while a prototype plays, home and the documents.
fn start<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let plays = k.playing().is_some();
    if !plays {
        ui.row("app", bx().h(28.0).mid().gap(3.0), |ui| {
            ui.tile(24.0);
            ui.icon(Icon::ChevronDown, 12.0, INK_MUTED);
            if k.pop == Some(Pop::App) {
                ui.menu("menu", Float::Under(6.0), 208.0, commands::app_menu(k), crate::Msg::Pop(None))
            }
        })
        .on_click(crate::Msg::Pop(Some(Pop::App)));
        ui.space(15.0);
    }
    let go = crate::Msg::Home(home::Msg::Show(home::Place::Home));
    if k.is_home() {
        // It is the tab in front, then.
        notch(k, ui, first(ui) + LEAD - 8.0 - 28.0 - ASIDE, 28.0 + ASIDE * 2.0);
        ui.row("home", bx().size(28.0, 28.0).center(), |ui| {
            ui.icon(Icon::Home, 16.0, INK);
        })
        .on_click(go)
        .tip(t("Home"), "");
    } else {
        ui.icon_button("home", Icon::Home, 28.0, false, go).tip(t("Home"), "");
    }
    ui.space(8.0);
    let (at, before) = (tabs_at(k, ui), first(ui) + LEAD);
    if plays {
        // Nothing of the editor is under the bar.
    } else if k.is_home() {
        ui.space(at - before)
    } else {
        build::switch(k, ui);
        ui.space(BESIDE);
        command(k, ui, "undo", Icon::Undo, Command::Undo);
        ui.space(2.0);
        command(k, ui, "redo", Icon::Redo, Command::Redo);
        ui.space(at - before - SWITCH - STEPS)
    }
    tabs(k, ui, at);
    command(k, ui, "new", Icon::Plus, Command::New)
}

/// A button of the bar that asks for a command.
fn command(k: &Kalka, ui: &mut Ui<crate::Msg>, key: &str, icon: Icon, c: Command) {
    let (words, keys) = tip_of(c);
    let off = !commands::can(k, c);
    ui.row(key, bx().size(28.0, 28.0).center().round(6.0).hover(if off { Ink::CLEAR } else { FIELD }), |ui| {
        ui.icon(icon, 16.0, if off { INK_OFF } else { INK_MUTED });
    })
    .on_click(if off { crate::Msg::Pop(None) } else { crate::Msg::Do(c) })
    .tip(words, keys);
}

/// How long a tab says that it was saved, and the part of it, on the curve of `Ui::ease`, that the tick stays.
const SAVED: f32 = 1.4;
const TICKED: f32 = 0.96;

/// The tabs are over the canvas they show, from its left side; on Home they show nothing, and follow its own.
fn tabs_at<M: Clone>(k: &Kalka, ui: &Ui<M>) -> f32 {
    if k.is_home() {
        return first(ui) + LEAD + MEETS + 3.0;
    }
    let least = first(ui) + LEAD + SWITCH + STEPS + MEETS + 3.0;
    if k.is_wide() || k.is_home() { least } else { least.max(layout::Spots::of(k, ui.window()).stage.x + MEETS) }
}
fn tabs_end<M: Clone>(k: &Kalka, ui: &Ui<M>) -> f32 {
    // The words of a site are longer than those of a design, and change with what one does: it is what they take.
    let most = ui.window().0 - last(ui) - (END - 12.0).max(if k.is_home() { 0.0 } else { k.bar.acts.get() });
    let right = if k.is_home() || k.is_wide() { most } else { most.min(layout::Spots::of(k, ui.window()).stage.right() + 40.0) };
    right - NEW
}

/// How round the tab in front is, and where it meets the sheet; how far it is from the top of the window.
const ROUND: f32 = 10.0;
const MEETS: f32 = 9.0;
const OVER: f32 = 7.0;
/// What Home has on each side of its icon, when it is in front.
const ASIDE: f32 = 6.0;
/// Whether the tab in front is a part of what it shows.
fn is_joined(k: &Kalka) -> bool {
    !k.is_home() && !k.is_wide() && k.playing().is_none()
}
/// What the tab in front is made of: what is under it.
fn under(k: &Kalka) -> Ink {
    if k.is_home() || k.sees_variables() || k.sees_contents() || k.is_reading() { PANEL } else if k.has_rulers() && !k.at_door() { RULER } else { crate::design::ground(k) }
}
/// The sheet comes up to the tab in front. From one to the other, the side that goes first pulls the other.
fn notch<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, x: f32, w: f32) {
    let (fast, slow) = (0.22, 0.4);
    let right = ui.ease("front", if x >= k.bar.was.get() { 1.0 } else { 0.0 }, 0.0) > 0.5;
    k.bar.was.set(x);
    let (a, b) = (ui.ease("left", x, if right { slow } else { fast }), ui.ease("right", x + w, if right { fast } else { slow }));
    k.bar.front.set((a, b));
    let ink = under(k);
    let wide = ui.window().0;
    ui.paint("notch", bx().size(wide, TOP_H).float(Float::At(0.0, 0.0)), move |p, r| {
        let (ink, line) = (ink.of(p.light), LINE.of(p.light));
        let k = p.scene.scale;
        let px = |v: f32| (v * k).round() / k;
        let side = TOP_H - OVER;
        let y = r.y + OVER;
        // One side: its corner, and where it meets the sheet.
        let edge = |k: f32, turned: bool| {
            let mut all: Vec<(f32, f32)> = vec![(side, 0.5)];
            let mut turn = |x: f32, y: f32, r: f32, from: f32, by: f32| all.extend((0..=12).map(|i| from + by * FRAC_PI_2 * i as f32 / 12.0).map(|a| (x + r * a.cos(), y + r * a.sin())));
            turn(MEETS + ROUND, ROUND, ROUND - 0.5, -FRAC_PI_2, -1.0);
            turn(0.0, side - MEETS + 0.5, MEETS + 0.5, 0.0, 1.0);
            all.into_iter().map(|(x, y)| (if turned { side - x } else { x } * k, y * k)).collect::<Vec<_>>()
        };
        let (from, to) = (px(r.x + a - MEETS), px(r.x + b + MEETS - side));
        for (turned, x) in [(false, from), (true, to)] {
            let at = Rect::new(x, y, side, side);
            p.text.drawing(p.scene, 0x7461_6273_0000 + turned as u64, at, ink, |s| {
                let mut path = Path::default();
                for (i, (x, y)) in edge(s / side, turned).into_iter().enumerate() {
                    if i == 0 { path.move_to(x, y) } else { path.line_to(x, y) }
                }
                path.line_to(if turned { s } else { 0.0 }, s);
                path.line_to(if turned { 0.0 } else { s }, s);
                path.close();
                path
            });
            p.text.drawing(p.scene, 0x7461_6273_0002 + turned as u64, at, line, |s| Path::stroke(&edge(s / side, turned), s / side))
        }
        let (x, end) = (from + side, to);
        if end > x {
            p.scene.fill(Rect::new(x, y + 0.5, end - x, side - 0.5), ink);
            p.scene.fill(Rect::new(x, y, end - x, 1.0), line)
        }
    });
}
/// Over the border of the sheet, where the tab in front opens in it.
pub fn opening(k: &Kalka, ui: &mut Ui<crate::Msg>) {
    let (a, b) = k.bar.front.get();
    if (is_joined(k) || k.is_home()) && b > a {
        // Its line goes on under the first points of the curve, until the two are one.
        let more = MEETS - 4.0;
        ui.rect("opening", bx().size(b - a + more * 2.0, 1.0).bg(under(k)).float(Float::At(a - more, TOP_H)));
    }
}

fn tabs<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, at: f32) {
    let msg = crate::Msg::TopBar;
    // Those of this window; `front` is the one before the person among them.
    let here: Vec<usize> = k.here().collect();
    let front = here.iter().position(|i| *i == k.tab).unwrap_or_default();
    let names: Vec<_> = here.iter().map(|i| &k.tabs[*i]).map(|t| (t.name(), if t.site.is_some() { build::is_unsent(t) } else { !t.edit.doc.is_saved() }, t.key)).collect();
    // Once it is saved, a pen draws a tick in the place of the dot, which then gives its room back.
    let saved: Vec<(f32, f32)> = names
        .iter()
        .map(|(_, new, key)| {
            let v = ui.ease(("saved", key), if *new { 0.0 } else { 1.0 }, if *new { 0.0 } else { SAVED });
            (v, ui.ease(("mark", key), if *new || v < TICKED { 1.0 } else { 0.0 }, 0.2))
        })
        .collect();
    let own: Vec<f32> = names.iter().zip(&saved).map(|((n, ..), (_, mark))| (ui.width(n, txt(14.0)) + 73.0 + 14.0 * mark).clamp(TAB_W.0, TAB_W.1).ceil()).collect();
    let room = (tabs_end(k, ui) - at).max(TAB_W.0);
    let wide = fitted(&own, room, front);
    let full = wide.iter().map(|w| w + TAB_GAP).sum::<f32>() - TAB_GAP > room;
    let room = if full { (room - ARROWS).max(TAB_W.0) } else { room };
    // Scrolled away, the tab in front stays away until another one comes in front.
    let now = (front, here.len(), room as i32);
    let (from, to) = in_sight(&wide, room, k.bar.from.get(), (k.bar.seen.replace(now) != now).then_some(front));
    k.bar.from.set(from);
    let arrow = |ui: &mut Ui<crate::Msg>, key: &str, icon, can: bool, on| {
        let r = ui.row(key, bx().size(28.0, 24.0).center().round(6.0).hover(if can { FIELD } else { Ink::CLEAR }), |ui| {
            ui.icon(icon, 14.0, if can { INK_MUTED } else { INK_OFF });
        });
        if can {
            r.on_click(msg(Msg::Scroll(on)));
        }
    };
    let joined = is_joined(k);
    if !k.is_home() {
        k.bar.front.set((0.0, 0.0))
    }
    let start = at + if full { ARROWS / 2.0 } else { 0.0 };
    let begins = |i: usize| start + wide[from..i].iter().map(|w| w + TAB_GAP).sum::<f32>();
    k.bar.places.replace((from..to).map(|i| (names[i].2, begins(i), wide[i])).collect());
    if joined && (from..to).contains(&front) {
        let x = begins(front);
        notch(k, ui, x, wide[front])
    }
    if full {
        arrow(ui, "before", Icon::ChevronLeft, from > 0, false)
    }
    ui.row("tabs", bx().h(28.0).mid(), |ui| {
        for i in from..to {
            let (name, new, key) = &names[i];
            let (on, at) = (i == front && !k.is_home(), here[i]);
            // One with a short name has all it needs.
            let narrow = !on && wide[i] < TAB_NARROW.min(own[i]);
            let side = if narrow { 8.0 } else { 12.0 };
            let look = bx().size(wide[i], 28.0).mid().gap(8.0).pads(side, 0.0, 8.0, 0.0).round(7.0).enter(Enter::From(-10.0, 0.0, 0.0)).settles();
            ui.row(("tab", key), if on && joined { look } else if on { look.glides(TAB) } else { look.hover(FIELD) }, |ui| {
                let hot = ui.hot();
                let ink = if on || hot { INK } else { INK_MUTED };
                // A narrow one of a site has its sign alone, in its middle; one of a design has its name alone.
                let site = k.tabs[at].site.is_some();
                let alone = narrow && site;
                let look = bx().fill_w().mid().gap(if narrow { 4.0 } else { 8.0 });
                ui.row("name", if alone { look.justify(Align::Center) } else { look }, |ui| {
                    if site || !narrow {
                        build::chip(ui, &k.tabs[at], ink)
                    }
                    if !alone {
                        ui.text(name.clone(), txt(14.0).color(ink));
                    }
                    if *new {
                        ui.rect("new", bx().size(6.0, 6.0).round(3.0).bg(ACCENT).enter(Enter::Pop));
                    } else if saved[i].1 > 0.0 {
                        let (v, there) = saved[i];
                        ui.paint("tick", bx().size(6.0, 6.0), move |p, r| {
                            // Larger than the dot, around the same middle.
                            p.scene.push_free_clip();
                            p.tick(r.grown(5.0), INK_MUTED.fade(there), (v / 0.5).min(1.0));
                            p.scene.pop_clip()
                        });
                    }
                });
                if narrow {
                    return;
                }
                // The cross keeps its room, and shows on the tab in front and on the one pointed at.
                ui.row("close", bx().size(18.0, 18.0).center().round(4.0).hover(FIELD), |ui| {
                    if on || hot {
                        ui.icon(Icon::Close, 12.0, INK_MUTED);
                    }
                })
                .on_click(msg(Msg::Close(at)))
                .tip(t("Close"), "");
            })
            .on_pointer(move |p: Pointer| match (p.act, p.button) {
                (Act::Down, Button::Left) => Some(msg(Msg::Show(at))),
                // Held where it was taken.
                (Act::Drag, Button::Left) if !(-OUT..p.rect.h + OUT).contains(&p.y) => Some(msg(Msg::Pull(at, (p.rect.x + p.x - p.dx, p.rect.y + p.y - p.dy)))),
                // Past the middle of another one, it takes its place.
                (Act::Drag, Button::Left) if !(0.0..p.rect.w).contains(&p.x) => Some(msg(Msg::Slide(at, p.rect.x + p.x))),
                (Act::Down, Button::Middle) => Some(msg(Msg::Close(at))),
                (Act::Down, Button::Right) => Some(crate::Msg::Pop(Some(Pop::Tab(at, p.rect.x + p.x, p.rect.y + p.y)))),
                (Act::Wheel { dx, dy, .. }, _) if full && (dx + dy).abs() > 1.0 => Some(msg(Msg::Scroll(dx + dy > 0.0))),
                _ => None,
            })
            .tip(if narrow { name } else { "" }, "");
            // Only the tab in front has a ground: a line parts the others, and the last one from what makes a new one.
            let parts = !on && (i + 1 != front || k.is_home() || i + 1 == to);
            let shown = ui.ease(("parts", key), if parts { 1.0 } else { 0.0 }, 0.2);
            ui.row(("parts", key), bx().size(TAB_GAP, 28.0).center().settles(), |ui| {
                ui.rect("line", bx().size(1.0, 14.0).bg(PILL.fade(shown)));
            });
        }
    });
    if full {
        arrow(ui, "after", Icon::Chevron, to < names.len(), true)
    }
    ui.space(if joined { MEETS - TAB_GAP } else { 0.0 })
}

/// The menu of a tab, by the other button.
pub fn tab_menu(k: &Kalka, i: usize) -> Vec<Item<crate::Msg>> {
    let msg = crate::Msg::TopBar;
    vec![commands::item(k, Command::New), Item::LINE, Item::new(t("Close"), msg(Msg::Close(i))), Item::new(t("Close other tabs"), msg(Msg::CloseOthers(i))).off(k.here().nth(1).is_none()), commands::item(k, Command::Reopen), Item::LINE, Item::new(t("Move tab to new window"), msg(Msg::MoveOut(i))).off(!k.can_move_out(i)), commands::item(k, Command::NewWindow)]
}

/// What acts on the document on screen. The tabs give way to it.
fn end<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let id = ui.id_of("acts");
    ui.watch(id);
    ui.row("acts", bx().mid(), |ui| acts(k, ui));
    let was = ui.was_at(id).map(|r| r.w.ceil());
    if was.is_none_or(|w| k.bar.acts.replace(w) != w) {
        ui.again_in(0.0)
    }
}
/// Whether there is little room in the bar.
pub fn is_tight<M: Clone>(ui: &Ui<M>) -> bool {
    ui.window().0 - ui.frame_buttons().1 < TIGHT
}
fn acts<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let zoom = format!("{}%", (k.now().edit.camera.zoom * 100.0).round());
    crate::agent::finished::view(k, ui);
    build::strip(k, ui);
    // A list has no zoom; that of a site is also under the View menu.
    if !k.sees_contents() && !(k.site().is_some() && is_tight(ui)) {
        ui.row("zoom", bx().h(28.0).mid().pad_xy(6.0, 0.0).round(6.0).hover(FIELD), |ui| {
            ui.text(zoom.clone(), txt(13.0).color(INK_MUTED));
            if k.pop == Some(Pop::Zoom) {
                ui.popover("menu", Float::UnderRight(6.0), bx().w(256.0).pad(5.0), crate::Msg::Pop(None), |ui| {
                    ui.row("zoom", bx().fill_w().h(32.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD), |ui| {
                        ui.field("field", &zoom, Field::new(txt(13.0)).auto().select_all().at(bx().fill())).on_commit(|s| crate::Msg::TopBar(Msg::Zoom(s)));
                    });
                    ui.row("rule", bx().fill_w().pads(7.0, 4.0, 7.0, 4.0), |ui| ui.hline());
                    ui.menu_lines(commands::zoom_menu(k))
                });
            }
            if k.pop == Some(Pop::Layout) {
                ui.menu("layout", Float::UnderRight(6.0), 208.0, layout::menu(k), crate::Msg::Pop(None))
            }
        })
        .on_click(crate::Msg::Pop(Some(Pop::Zoom)));
        ui.space(4.0);
    }
    if k.is_wide() {
        command(k, ui, "wide", Icon::Shrink, Command::Wide);
        ui.space(4.0)
    }
    if k.site().is_none() || build::can_visit(k) {
        command(k, ui, "play", Icon::Play, Command::Play);
        ui.space(4.0)
    }
    if k.bell.shows(k) {
        bell::view(k, ui);
        ui.space(4.0)
    }
    people::faces(k, ui);
    ui.row("me", bx().size(28.0, 28.0).center().round(6.0).hover(FIELD), |ui| k.my_face(ui, 18.0)).on_click(crate::Msg::Do(Command::Settings)).tip(k.my_name(), "");
    ui.space(if is_tight(ui) { 4.0 } else { 10.0 });
    if crate::cloud::is_demo() {
        // The app itself does the rest.
        ui.text_button("app", t("Get the app"), true, crate::Msg::TopBar(Msg::GetApp));
    } else if k.site().is_some() {
        build::end(k, ui)
    } else {
        people::share(k, ui)
    }
}

#[cfg(test)]
mod tests {
    use super::{TAB_GAP, fitted, in_sight};

    #[test]
    fn tabs_give_way_to_each_other() {
        let long = |w: &[f32]| w.iter().sum::<f32>() + TAB_GAP * (w.len() - 1) as f32;
        assert_eq!(fitted(&[100.0, 200.0], 400.0, 0), [100.0, 200.0]);
        // The widest first, then all.
        assert_eq!(fitted(&[100.0, 200.0, 200.0], 412.0, 0), [100.0, 150.0, 150.0]);
        let many = fitted(&[160.0; 8], 690.0, 3);
        assert!(long(&many) <= 690.0 && many[3] == 128.0 && many[0] >= 72.0, "{many:?}");
        assert_eq!(fitted(&[160.0; 40], 690.0, 0)[1..], [72.0; 39]);
        assert!(fitted(&[], 10.0, 0).is_empty());
    }

    #[test]
    fn the_row_of_tabs_scrolls_only_when_it_is_full() {
        let w = [100.0; 6];
        assert_eq!(in_sight(&w, 700.0, 0, None), (0, 6));
        assert_eq!(in_sight(&w, 700.0, 4, None), (0, 6));
        assert_eq!(in_sight(&w, 320.0, 0, None), (0, 3));
        // The end stays at the end, the tab in front comes in sight, and one always shows.
        assert_eq!(in_sight(&w, 320.0, 9, None), (3, 6));
        assert_eq!(in_sight(&w, 320.0, 0, Some(4)), (2, 5));
        assert_eq!(in_sight(&w, 320.0, 3, Some(1)), (1, 4));
        assert_eq!(in_sight(&w, 20.0, 0, Some(5)), (5, 6));
        assert_eq!(in_sight(&[], 20.0, 0, None), (0, 0));
    }
}
