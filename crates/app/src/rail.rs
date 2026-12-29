// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::agent::crew;
use crate::layout::{EDGE_W, RAIL_W};
use crate::shell::{Pop, tip_of};
use crate::welcome::tour::Spot;
use crate::{Command, Kalka, commands, person, settings, t};
use kalka_gfx::Path;
use kalka_here::BROWSER;
use kalka_ui::theme::*;
use kalka_ui::{Act, Cursor, Float, Icon, Ink, Item, Rect, Ui, bx};
use std::f32::consts::FRAC_PI_2;

/// The panels of the left, each opened by its button.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Panel {
    Agent,
    Project,
    Layers,
    Assets,
    Variables,
    Code,
    Folder,
    History,
    Comments,
    Lint,
}

#[derive(Clone, Copy, Debug)]
pub enum Msg {
    Open(Panel),
    /// A button carried along the rail: which one, how far, and what the pointer did.
    Carry(Panel, f32, Act),
    /// In the rail, or out of it.
    Show(Panel),
    Reset,
}

/// A button on its way: where it was in the rail, and how far it went.
#[derive(Clone, Copy)]
pub struct Carried {
    panel: Panel,
    from: usize,
    dy: f32,
}
impl Carried {
    fn to(&self, count: usize) -> usize {
        let to = self.from as f32 + (self.dy / STEP).round();
        to.clamp(0.0, count.saturating_sub(1) as f32) as usize
    }
}

type Entry = (Panel, Icon, &'static str);
/// Every panel, in its usual place. The words are also what the settings keep.
const ALL: [Entry; 10] = [
    (Panel::Agent, Icon::Agent, "Agent"),
    (Panel::Project, Icon::Brief, "Project"),
    (Panel::Layers, Icon::Layers, "Layers"),
    (Panel::Assets, Icon::Component, "Assets"),
    (Panel::Variables, Icon::Palette, "Variables"),
    (Panel::Code, Icon::SourceCode, "Code"),
    (Panel::History, Icon::Branch, "History"),
    (Panel::Comments, Icon::Comment, "Comments"),
    (Panel::Folder, Icon::Folder, "Folder"),
    (Panel::Lint, Icon::Task, "Design issues"),
];
fn name(p: Panel) -> &'static str {
    ALL.iter().find(|e| e.0 == p).map_or("", |e| e.2)
}

/// Every panel in the person's order, those out of the rail too.
fn ordered(k: &Kalka) -> Vec<Entry> {
    let kept = &k.own.prefs.rail;
    let mut v: Vec<Entry> = kept.iter().filter_map(|n| ALL.iter().find(|e| e.2 == n).copied()).collect();
    for (i, e) in ALL.iter().enumerate() {
        if !v.iter().any(|o| o.0 == e.0) {
            // After the one it usually follows.
            let at = ALL[..i].iter().rev().find_map(|b| v.iter().position(|o| o.0 == b.0)).map_or(0, |at| at + 1);
            v.insert(at, *e)
        }
    }
    v.retain(|e| (e.0 != Panel::Agent || k.has_ai()) && !(BROWSER && matches!(e.0, Panel::Project | Panel::Folder)));
    v
}
fn is_in(k: &Kalka, p: Panel) -> bool {
    !k.own.prefs.rail_off.iter().any(|n| n == name(p))
}
/// What the rail shows: a panel that was taken out has its button while it is open.
fn shown(k: &Kalka) -> Vec<Entry> {
    let mut v = ordered(k);
    v.retain(|e| is_in(k, e.0) || k.panel == Some(e.0));
    if let Some(c) = &k.carried
        && let Some(at) = v.iter().position(|e| e.0 == c.panel)
    {
        let e = v.remove(at);
        v.insert(c.to(v.len() + 1), e)
    }
    v
}
/// Whether its button is there.
pub(crate) fn is_shown(k: &Kalka, p: Panel) -> bool {
    shown(k).iter().any(|e| e.0 == p)
}
/// The place of the open panel in the rail, from the top.
pub fn place(k: &Kalka) -> usize {
    shown(k).iter().position(|e| k.panel == Some(e.0)).unwrap_or(0)
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        // The button of the open panel closes it.
        Msg::Open(p) => {
            k.pop = None;
            k.panel = (k.panel != Some(p)).then_some(p);
            if k.panel == Some(Panel::Agent) {
                settings::look_at_programs(k)
            }
        }
        Msg::Carry(p, dy, act) => match act {
            Act::Drag => {
                k.pop = None;
                let from = k.carried.map(|c| c.from).or_else(|| shown(k).iter().position(|e| e.0 == p));
                k.carried = from.map(|from| Carried { panel: p, from, dy })
            }
            Act::Up => {
                let new = shown(k);
                if k.carried.take().is_some() {
                    // Those out of the rail keep their place after the one they follow.
                    let mut all: Vec<Entry> = ordered(k);
                    let out: Vec<(Option<Panel>, Entry)> = all.iter().enumerate().filter(|(_, e)| !new.iter().any(|n| n.0 == e.0)).map(|(i, e)| (i.checked_sub(1).map(|b| all[b].0), *e)).collect();
                    all = new;
                    for (after, e) in out {
                        let at = after.and_then(|a| all.iter().position(|o| o.0 == a)).map_or(0, |i| i + 1);
                        all.insert(at, e)
                    }
                    k.own.prefs.set(|p| p.rail = all.iter().map(|e| e.2.into()).collect())
                }
            }
            _ => {}
        },
        Msg::Show(p) => {
            let (n, off) = (name(p), is_in(k, p));
            k.own.prefs.set(|p| {
                p.rail_off.retain(|o| o != n);
                if off {
                    p.rail_off.push(n.into())
                }
            })
        }
        Msg::Reset => {
            k.pop = None;
            k.own.prefs.set(|p| (p.rail, p.rail_off) = (vec![], vec![]))
        }
    }
}

/// Which panels are in the rail, each with its tick.
fn choices(k: &Kalka) -> Vec<Item<crate::Msg>> {
    let rail = |m| crate::Msg::Rail(m);
    let mut v = vec![Item::title(t("In the sidebar"))];
    v.extend(ordered(k).into_iter().map(|(p, icon, words)| Item::new(t(words), rail(Msg::Show(p))).icon(icon).tick(is_in(k, p))));
    let p = &k.own.prefs;
    v.extend([Item::LINE, Item::new(t("Reset the sidebar"), rail(Msg::Reset)).off(p.rail.is_empty() && p.rail_off.is_empty())]);
    v
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let wide = k.is_wide();
    let all = shown(k);
    let button = |ui: &mut Ui<'a, crate::Msg>, (p, icon, words): Entry, under: f32| {
        let on = !k.at_door() && k.panel == Some(p);
        let open = crate::Msg::Rail(Msg::Open(p));
        let b = if p == Panel::Agent {
            agent(k, ui, words, on && wide).on_click(open)
        } else if on && !wide {
            ui.row(words, bx().size(SIDE, SIDE).center().settles(), |ui| drop(ui.icon(icon, 16.0, INK))).on_click(open)
        } else {
            let hover = if on { Ink::CLEAR } else { FIELD };
            ui.row(words, bx().size(SIDE, SIDE).center().round(if wide { SIDE / 2.0 } else { 6.0 }).hover(hover).settles(), |ui| {
                let ink = if on || ui.hot() { INK } else { INK_MUTED };
                if under <= 0.0 {
                    ui.icon(icon, 16.0, ink);
                    return;
                }
                // It turns as the drop comes under it.
                ui.stack("both", bx().size(16.0, 16.0), |ui| {
                    ui.icon(icon, 16.0, ink.fade(1.0 - under));
                    ui.icon(icon, 16.0, BAR.fade(under));
                });
            })
            .on_click(open)
        };
        let b = b.on_drag(move |e| matches!(e.act, Act::Drag | Act::Up).then_some(crate::Msg::Rail(Msg::Carry(p, e.dy, e.act))));
        k.is_toured(Spot::Rail(p), b.tip(if k.carried.is_some() { "" } else { t(words) }, "").id())
    };
    // On the ground of the window, it starts lower: the notch of the first button is under the sheet's corner.
    let b = if wide { bx().fill_w().pad_xy(0.0, PAD) } else { bx().w(EDGE_W + RAIL_W - 1.0).fill_h().pads(0.0, TOP, 0.0, 5.0) };
    let at = if wide { bx().fill_w() } else { bx().w(EDGE_W + RAIL_W).fill_h() };
    let rail = ui.stack("rail-at", at, |ui| {
        let drop = if wide { bead(k, ui, &all) } else { None };
        // How much of a button the drop is under.
        let under = |i: usize| drop.map_or(0.0, |(top, bottom, there)| (bottom.min(i as f32 * STEP + SIDE) - top.max(i as f32 * STEP)).max(0.0) / SIDE * there);
        if let Some(i) = all.iter().position(|e| !wide && !k.at_door() && k.panel == Some(e.0)) {
            let of = k.carried.filter(|c| k.panel == Some(c.panel));
            notch(ui, of.map_or(i as f32 * STEP, |c| c.from as f32 * STEP + c.dy), of.is_some())
        }
        ui.col("rail", b.mid().gap(GAP), |ui| {
            for (i, e) in all.iter().enumerate() {
                match k.carried.filter(|c| c.panel == e.0) {
                    // It stays under the pointer; the others make room.
                    Some(c) => {
                        let to = c.to(all.len());
                        let lift = c.dy - (to as f32 - c.from as f32) * STEP;
                        ui.stack(e.2, bx().size(SIDE, SIDE), |ui| {
                            ui.row("carried", bx().size(SIDE, SIDE).center().round(8.0).bg(MENU).border(EDGE).shadow(4.0, 14.0, 0.35).float(Float::At(0.0, lift)).level(1), |ui| {
                                if e.0 == Panel::Agent {
                                    ui.paint("creature", bx().size(19.0, 19.0), |p, r| person::paint_creature(p, r, crew::name(0), crew::color(0)));
                                } else {
                                    ui.icon(e.1, 16.0, INK);
                                }
                            });
                        })
                        .cursor(Cursor::Grabbing)
                        .on_drag(move |p| matches!(p.act, Act::Drag | Act::Up).then_some(crate::Msg::Rail(Msg::Carry(c.panel, p.dy, p.act))));
                    }
                    None => button(ui, *e, under(i)),
                }
            }
            ui.stack("more", bx().settles(), |ui| {
                let open = k.pop == Some(Pop::MorePanels);
                ui.icon_button("button", Icon::More, SIDE, open, crate::Msg::Pop(Some(Pop::MorePanels))).tip(t("Arrange the sidebar"), "");
                if open {
                    ui.menu("menu", Float::Beside(8.0), 220.0, choices(k), crate::Msg::Pop(None))
                }
            });
            if !wide {
                ui.push();
                foot(k, ui, Float::Beside(8.0))
            }
        });
        if let Some(Pop::RailMenu(x, y)) = k.pop {
            ui.menu("menu", Float::Window(x, y), 220.0, choices(k), crate::Msg::Pop(None))
        }
    });
    rail.on_right(|(x, y)| crate::Msg::Pop(Some(Pop::RailMenu(x, y))));
}

/// What is not a panel: help, and the settings. The menu opens on that side.
pub fn foot<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, side: Float) {
    ui.stack("help", bx(), |ui| {
        let open = k.pop == Some(Pop::Help);
        ui.icon_button("button", Icon::Help, SIDE, open, crate::Msg::Pop(Some(Pop::Help))).tip(if open { "" } else { t("Help") }, "");
        if open {
            ui.menu("menu", side, 220.0, commands::help_menu(k), crate::Msg::Pop(None))
        }
    });
    let (words, keys) = tip_of(Command::Settings);
    ui.icon_button("settings", Icon::Settings, SIDE, false, crate::Msg::Do(Command::Settings)).tip(words, keys);
}

const SIDE: f32 = 32.0;
const GAP: f32 = 4.0;
/// Over the first button of the island.
const PAD: f32 = 9.0;
const TOP: f32 = 22.0;
const STEP: f32 = SIDE + GAP;

/// The agent on screen, in person: a creature, not a tool. A point says it works, or waits for an answer.
fn agent<'u, 'a>(k: &'a Kalka, ui: &'u mut Ui<'a, crate::Msg>, key: &str, on: bool) -> kalka_ui::On<'u, 'a, crate::Msg> {
    let tab = k.tabs.get(k.tab);
    let who = tab.and_then(|t| k.agents.chat_of(t)).map_or(0, |c| c.who);
    let state = tab.map(|t| k.agents.chats_of(t)).into_iter().flatten().fold(None, |s, c| if c.asks() { Some(ACCENT) } else { s.or(c.is_busy().then(|| crew::color(c.who))) });
    ui.row(key, bx().size(SIDE, SIDE).center().round(if k.is_wide() { SIDE / 2.0 } else { 8.0 }).hover(if on { Ink::CLEAR } else { FIELD }).settles(), |ui| {
        ui.paint("creature", bx().size(19.0, 19.0), move |p, r| {
            person::paint_creature(p, r, crew::name(who), crew::color(who));
            if let Some(c) = state {
                p.round(Rect::new(r.right() - 5.0, r.bottom() - 5.0, 9.0, 9.0), 4.5, PANEL);
                p.round(Rect::new(r.right() - 3.5, r.bottom() - 3.5, 6.0, 6.0), 3.0, c)
            }
        });
    })
}

/// On the island, which touches no sheet, the open panel has a drop under its button: round at rest, it stretches
/// and thins on its way to another button, and leaves where it was. Gives its top, its bottom, and how much of it is there.
fn bead(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, all: &[Entry]) -> Option<(f32, f32, f32)> {
    let of = k.carried.filter(|c| k.panel == Some(c.panel));
    let open = all.iter().position(|e| !k.at_door() && k.panel == Some(e.0));
    let y = open.map(|i| of.map_or(i as f32 * STEP, |c| c.from as f32 * STEP + c.dy)).or_else(|| ui.went("fast"))?;
    let there = ui.ease("there", if open.is_some() { 1.0 } else { 0.0 }, 0.22);
    // One that was not there begins at its button.
    let moves = ui.at_once(there <= 0.0 || of.is_some());
    let (fast, slow) = (ui.ease("fast", y, 0.22), ui.ease("slow", y, 0.4));
    ui.at_once(moves);
    let (top, bottom) = (fast.min(slow), fast.max(slow) + SIDE);
    ui.paint("drop", bx().fill_w().h(PAD + all.len() as f32 * STEP), move |p, r| {
        let w = (SIDE - ((bottom - top - SIDE) * 0.12).min(9.0)) * there;
        let less = SIDE * (1.0 - there) / 2.0;
        p.round(Rect::new(r.center().0 - w / 2.0, r.y + PAD + top + less, w, bottom - top - less * 2.0), w / 2.0, INK.fade(there.min(1.0)))
    });
    Some((top, bottom, there))
}

/// How far the notch goes around its button, and how round it is outside and where it meets the sheet.
const AROUND: f32 = 3.0;
const ROUND: f32 = 10.0;
const MEETS: f32 = 9.0;

/// The sheet reaches out to the button of the open panel. When it changes, the side that goes first pulls the
/// other: the notch stretches from one button to the next.
fn notch(ui: &mut Ui<'_, crate::Msg>, y: f32, held: bool) {
    let (fast, slow) = (ui.ease("fast", y, if held { 0.0 } else { 0.22 }), ui.ease("slow", y, if held { 0.0 } else { 0.4 }));
    let (top, bottom) = (fast.min(slow) - AROUND, fast.max(slow) + SIDE + AROUND);
    ui.paint("shape", bx().fill(), move |p, r| {
        // The buttons are in the middle of the rail, whose last point is under the border of the sheet.
        let x = r.x + (EDGE_W + RAIL_W - 1.0 - SIDE) / 2.0 - AROUND;
        let w = r.right() - x;
        let (top, bottom) = (r.y + TOP + top, r.y + TOP + bottom);
        // In the light, the border of the sheet is as good as the ground: the notch meets what is inside it.
        let meets = w - if p.light { 0.0 } else { 1.0 } - MEETS;
        // The upper half, or the lower one: its corner, and where it meets the sheet.
        let half = MEETS + ROUND;
        let edge = move |k: f32, low: bool| {
            let mut all = vec![(w, 0.0)];
            let mut turn = |x: f32, y: f32, r: f32, from: f32, by: f32| all.extend((0..=12).map(|i| from + by * FRAC_PI_2 * i as f32 / 12.0).map(|a| (x + r * a.cos(), y + r * a.sin())));
            turn(meets, 0.0, MEETS, 0.0, 1.0);
            turn(ROUND, half, ROUND, -FRAC_PI_2, -1.0);
            all.into_iter().map(|(x, y)| (x * k, if low { half - y } else { y } * k)).collect::<Vec<_>>()
        };
        let (panel, line) = (PANEL.of(p.light), LINE.of(p.light));
        // Whole pixels, for the parts to touch.
        let px = |v: f32, k: f32| (v * k).round() / k;
        let k = p.scene.scale;
        let (up, down) = (px(top - MEETS, k), px(bottom - ROUND, k));
        for (low, y) in [(false, up), (true, down)] {
            let at = Rect::new(x, y, w, w);
            p.text.drawing(p.scene, 0x6e6f_7463_6800 + p.light as u64 * 2 + low as u64, at, panel, |side| {
                let mut path = Path::default();
                for (i, (x, y)) in edge(side / w, low).into_iter().enumerate() {
                    if i == 0 { path.move_to(x, y) } else { path.line_to(x, y) }
                }
                path.line_to(side, if low { 0.0 } else { half * side / w });
                path.close();
                path
            });
            if !p.light {
                p.text.drawing(p.scene, 0x6e6f_7463_6804 + low as u64, at, line, |side| Path::stroke(&edge(side / w, low)[1..], side / w))
            }
        }
        let (from, to) = (up + half, down);
        p.scene.fill(Rect::new(x, from, w, to - from), panel);
        if !p.light {
            p.scene.fill(Rect::new(x, from, 1.0, to - from), line)
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use kalka_ui::{Button, Event, Harness, Key, Mods};

    #[test]
    fn a_person_arranges_the_rail() {
        let mut k = Kalka::new(std::sync::Arc::new(|| {}));
        k.add(crate::Tab::new(kalka_files::blank(), None));
        let mut h = Harness::new(k, 1200.0, 800.0);
        let names = |k: &Kalka| shown(k).iter().map(|e| e.0).collect::<Vec<_>>();
        assert_eq!(names(&h.app)[..3], [Panel::Agent, Panel::Project, Panel::Layers]);
        // The agent goes under the layers; a click after it still opens a panel.
        let at = |i: usize| (22.0, 74.0 + 16.0 + i as f32 * STEP);
        let carry = |h: &mut Harness<Kalka>, from: usize, to: usize| {
            let (a, b) = (at(from), at(to));
            h.event(Event::Move { x: a.0, y: a.1 });
            h.event(Event::Down(Button::Left));
            for i in 1..=4 {
                h.event(Event::Move { x: a.0, y: a.1 + (b.1 - a.1) * i as f32 / 4.0 });
                h.frame()
            }
            h.event(Event::Up(Button::Left));
            h.frame()
        };
        let open = h.app.panel;
        carry(&mut h, 0, 2);
        assert_eq!((names(&h.app)[..3].to_vec(), h.app.panel), (vec![Panel::Project, Panel::Layers, Panel::Agent], open));
        // One goes out of it, by the menu of a right click, and is still in the menu.
        let (x, y) = at(0);
        h.press(x, y, Button::Right);
        h.frame();
        h.click_text("Project");
        assert!(!names(&h.app).contains(&Panel::Project) && h.sees("Project"));
        h.key(Key::Esc, Mods::NONE);
        // The order still knows it: it comes back where it was.
        carry(&mut h, 0, 1);
        h.send(crate::Msg::Rail(Msg::Show(Panel::Project)));
        assert_eq!(names(&h.app)[..3], [Panel::Project, Panel::Agent, Panel::Layers]);
        // One a later version brings has its usual place.
        h.app.own.prefs.set(|p| p.rail.retain(|n| n != "Comments"));
        let v = names(&h.app);
        let place = |p| v.iter().position(|o| *o == p).unwrap();
        assert_eq!(place(Panel::Comments), place(Panel::History) + 1);
        h.send(crate::Msg::Rail(Msg::Reset));
        assert_eq!(names(&h.app)[..3], [Panel::Agent, Panel::Project, Panel::Layers]);
    }
}
