// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where everything stands around the canvas: the side the tools are on, each panel in its column, as a
//! card or out of sight, and the canvas over the whole window with the rest in islands.
use crate::rail::Panel;
use crate::{Command, Kalka, commands, t};
use kalka_prefs::{Card, Edge, Prefs, Stand};
use kalka_ui::theme::*;
use kalka_ui::{Act, Align, Bx, Cursor, Cx, Enter, Float, Icon, Item, Pointer, Rect, Ui, bx, txt};

/// The bar of the window, its controls in the middle: the buttons of a Mac are there too, 22 from its top.
pub const TOP_H: f32 = 44.0;
pub const EDGE_W: f32 = 8.0;
pub const RAIL_W: f32 = 45.0;

/// Between the islands and the window's edges.
pub const GAP: f32 = 8.0;
/// Under the bar of the islands, and over the tools.
const ISLE_TOP: f32 = 56.0;
const ISLE_FOOT: f32 = 64.0;
const ISLE_RAIL: f32 = RAIL_W + 1.0;
/// Narrower than this, the tools in the middle would be over the islands on their left.
const CROWDED: f32 = 1100.0;
/// The panel beside the rail, at most.
const LEFT: (f32, f32) = (320.0, 640.0);
/// The narrowest a column gets, and a card: a colour is still read whole there.
const COLUMN: f32 = 264.0;
const CARD: (f32, f32) = (236.0, 200.0);
const CARD_HEAD: f32 = 32.0;
/// How far the pointer goes before a press on the grip of the tools carries them.
const START: f32 = 4.0;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Side {
    Left,
    Right,
}
use Side::{Left, Right};

#[derive(Clone, Copy, Debug)]
pub enum Msg {
    Tools(Edge),
    /// The tools carried by their grip; where the canvas is, for what they would land on.
    Grip(Pointer, Rect),
    Stand(Side, Stand),
    /// A card by its head, or by its corner.
    Card(Side, bool, Pointer),
    /// The line between a column and the canvas.
    Split(Side, Act),
    Reset,
}

/// The tools on their way to another side.
struct Carried {
    /// The bar's corner and the pointer, in the window, when it was pressed.
    bar: (f32, f32),
    from: (f32, f32),
    by: (f32, f32),
    moves: bool,
    to: Edge,
}

/// What is being dragged. It is kept in the settings once let go.
#[derive(Default)]
pub struct State {
    tools: Option<Carried>,
    card: Option<(Side, Card, Card)>,
    share: Option<(Side, f32)>,
}
impl State {
    /// Where the tools are while they are carried, in the window.
    fn carried(&self) -> Option<(f32, f32)> {
        self.tools.as_ref().filter(|c| c.moves).map(|c| (c.bar.0 + c.by.0, c.bar.1 + c.by.1))
    }
}

/// The window's parts, in points. The view and the canvas read the same numbers.
#[derive(Clone, Copy, Debug)]
pub struct Spots {
    pub stage: Rect,
    /// The panels, their borders and lines counted.
    pub left: Option<Rect>,
    pub right: Option<Rect>,
    /// The timeline, under the canvas or over it.
    pub foot: Option<Rect>,
}
/// How high the timeline is, and with the scenes of a film. Its sounds come under that.
const FOOT: (f32, f32) = (296.0, 358.0);

/// The editor beside the rail: what the columns and the canvas share.
fn room(window: (f32, f32)) -> Rect {
    let x = EDGE_W + RAIL_W;
    Rect::new(x, TOP_H + 1.0, (window.0 - x - EDGE_W).max(1.0), (window.1 - TOP_H - EDGE_W - 2.0).max(1.0))
}

/// What the columns take their part of: the border of the sheet is no one's.
fn shared(room: Rect) -> f32 {
    room.w - 1.0
}
fn share_in(share: f32, room: Rect) -> f32 {
    let least = (COLUMN / shared(room) * 100.0).max(10.0);
    share.clamp(least, least.max(30.0))
}

/// A card stays in the editor, however small the window became.
fn card_in(c: &Card, room: Rect) -> Card {
    let w = c.w.round().min((room.w - GAP * 2.0).max(CARD.0)).max(CARD.0);
    let y = c.y.min(room.h - CARD.1).max(GAP);
    let h = c.h.round().min((room.h - y - GAP).max(CARD.1)).max(CARD.1);
    Card { x: c.x.min(room.w - w - GAP).max(GAP), y, w, h }
}

fn foot_of(k: &Kalka) -> f32 {
    k.timeline().filter(|l| l.scene().is_some()).map_or(FOOT.0, |l| FOOT.1 + l.sounds_high())
}

impl Spots {
    pub fn of(k: &Kalka, window: (f32, f32)) -> Spots {
        let whole = Rect::new(0.0, 0.0, window.0, window.1);
        if k.bare {
            return Spots { stage: whole, left: None, right: None, foot: None };
        }
        if k.is_wide() {
            let most = (window.1 - ISLE_TOP - ISLE_FOOT).max(120.0);
            let left = k.panel.map(|_| {
                let x = GAP * 2.0 + ISLE_RAIL;
                // Every panel has the same place, in the middle of the height as the rail is: only what is in it changes.
                let h = most.min(LEFT.1);
                Rect::new(x, ISLE_TOP + ((most - h) / 2.0).round(), LEFT.0, h)
            });
            // The properties come with a selection. This is asked on Home too, where no document may be open.
            let right = k.here().next().is_some() && (k.shows_launch() || k.sees_contents() || !k.now().edit.picked().is_empty() || k.timeline().is_some_and(|l| l.asks_panel()));
            let right = right.then(|| Rect::new(window.0 - GAP - 272.0, ISLE_TOP, 272.0, most));
            // Over the tools, between the islands of both sides.
            let foot = k.timeline().is_some().then(|| {
                let x = left.map_or(GAP * 2.0 + ISLE_RAIL, |r| r.right() + GAP);
                let h = foot_of(k).min(most / 2.0);
                Rect::new(x, window.1 - ISLE_FOOT - h, (right.map_or(window.0, |r: Rect| r.x) - GAP - x).max(1.0), h)
            });
            return Spots { stage: whole, left, right, foot };
        }
        let room = room(window);
        let column = |side| (shared(room) * share_in(k.share(side), room) / 100.0).round();
        let card = |side| {
            let c = card_in(&k.card(side), room);
            Rect::new(if side == Left { room.x + c.x } else { room.right() - c.x - c.w }, room.y + c.y, c.w, c.h)
        };
        let mut stage = room;
        // The sheet's border closes the canvas where no column does.
        stage.w -= 1.0;
        let left = match k.stand(Left) {
            Stand::Hidden => None,
            Stand::Floating => Some(card(Left)),
            Stand::Docked => {
                let w = column(Left);
                stage = Rect::new(room.x + w, room.y, stage.w - w, room.h);
                Some(Rect::new(room.x, room.y, w, room.h))
            }
        };
        let right = match k.stand(Right) {
            Stand::Hidden => None,
            Stand::Floating => Some(card(Right)),
            Stand::Docked => {
                let w = column(Right);
                stage.w += 1.0 - w;
                Some(Rect::new(room.right() - w, room.y, w, room.h))
            }
        };
        stage.w = stage.w.max(1.0);
        let foot = k.timeline().is_some().then(|| {
            let h = foot_of(k).min(stage.h / 2.0).round();
            stage.h -= h;
            Rect::new(stage.x, stage.bottom(), stage.w, h)
        });
        Spots { stage, left, right, foot }
    }
    /// What of the canvas no panel covers, from side to side.
    pub fn free(&self) -> Rect {
        let left = self.left.map_or(self.stage.x, |r| r.right()).max(self.stage.x);
        let right = self.right.map_or(self.stage.right(), |r| r.x).min(self.stage.right());
        Rect::new(left, self.stage.y, (right - left).max(1.0), self.stage.h)
    }
}

impl Kalka {
    /// The canvas is over the whole window, with islands on it.
    pub fn is_wide(&self) -> bool {
        self.own.prefs.wide
    }
    /// How a panel stands in the usual frame. The left one shows as soon as the rail opens something.
    pub fn stand(&self, side: Side) -> Stand {
        let p = &self.own.prefs;
        match side {
            Left if self.panel.is_none() => Stand::Hidden,
            Left if p.left == Stand::Floating => Stand::Floating,
            Left => Stand::Docked,
            Right => p.right,
        }
    }
    fn share(&self, side: Side) -> f32 {
        let p = &self.own.prefs;
        match self.layout.share {
            Some((s, v)) if s == side => v,
            _ if side == Left => p.left_share,
            _ => p.right_share,
        }
    }
    fn card(&self, side: Side) -> Card {
        let p = &self.own.prefs;
        match &self.layout.card {
            Some((s, _, c)) if *s == side => c.clone(),
            _ if side == Left => p.left_card.clone(),
            _ => p.right_card.clone(),
        }
    }
    /// The panels as they were left, when the app opens or the islands go away.
    pub(crate) fn take_layout(&mut self) {
        let p = &self.own.prefs;
        self.panel = (!p.wide && p.left != Stand::Hidden).then_some(Panel::Layers)
    }
    /// Before each frame: the rail, a command or another part may have opened a panel, or closed it.
    pub(crate) fn keep_layout(&mut self) {
        let now = self.stand(Left);
        if !self.is_wide() && self.own.prefs.left != now {
            self.own.prefs.set(|p| p.left = now)
        }
    }
    pub(crate) fn go_wide(&mut self) {
        let on = !self.is_wide();
        self.keep_layout();
        self.own.prefs.set(|p| p.wide = on);
        self.bare = false;
        self.take_layout();
        let words = crate::words::say("{0} brings back the full interface", &[&commands::keys_of(Command::Wide)]);
        if on {
            self.notice = Some(words)
        } else if self.notice.as_ref() == Some(&words) {
            // It is back: nothing left to say.
            self.notice = None
        }
    }
    /// The columns as wide as at first, the rest as it is.
    pub(crate) fn reset_widths(&mut self) {
        let fresh = Prefs::default();
        self.own.prefs.set(|p| (p.left_share, p.right_share) = (fresh.left_share, fresh.right_share))
    }
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    if matches!(m, Msg::Tools(_) | Msg::Stand(..) | Msg::Reset) {
        k.pop = None
    }
    match m {
        Msg::Tools(e) => k.own.prefs.set(|p| p.tools = e),
        Msg::Stand(Left, to) => {
            if to == Stand::Hidden {
                k.panel = None
            } else {
                k.panel.get_or_insert(Panel::Layers);
                k.own.prefs.set(|p| p.left = to)
            }
        }
        Msg::Stand(Right, to) => k.own.prefs.set(|p| p.right = to),
        Msg::Reset => {
            let fresh = Prefs::default();
            k.own.prefs.set(|p| {
                p.tools = fresh.tools;
                (p.left, p.right, p.wide) = (fresh.left, fresh.right, false);
                (p.left_card, p.right_card) = (fresh.left_card, fresh.right_card);
                (p.left_share, p.right_share) = (fresh.left_share, fresh.right_share)
            });
            k.panel.get_or_insert(Panel::Layers);
        }
        Msg::Grip(p, stage) => match p.act {
            Act::Down => {
                k.layout.tools = Some(Carried { bar: (p.rect.x - 6.0, p.rect.y - 6.0), from: (p.rect.x + p.x, p.rect.y + p.y), by: (0.0, 0.0), moves: false, to: k.own.prefs.tools });
            }
            Act::Drag => {
                if let Some(c) = &mut k.layout.tools {
                    c.by = (p.dx, p.dy);
                    c.moves |= p.dx.hypot(p.dy) >= START;
                    c.to = nearest(stage, c.from.0 + p.dx, c.from.1 + p.dy)
                }
            }
            Act::Up => {
                if let Some(c) = k.layout.tools.take().filter(|c| c.moves) {
                    k.own.prefs.set(|p| p.tools = c.to)
                }
            }
            _ => {}
        },
        Msg::Card(side, size, p) => match p.act {
            Act::Down => {
                let c = card_in(&k.card(side), room(cx.window()));
                k.layout.card = Some((side, c.clone(), c))
            }
            Act::Drag => {
                if let Some((_, from, now)) = &mut k.layout.card {
                    // The right card counts from the right: going right brings it nearer.
                    let across = if side == Left { p.dx } else { -p.dx };
                    let to = if size { Card { w: from.w + across, h: from.h + p.dy, ..from.clone() } } else { Card { x: from.x + across, y: from.y + p.dy, ..from.clone() } };
                    *now = card_in(&to, room(cx.window()))
                }
            }
            Act::Up => {
                if let Some((_, _, c)) = k.layout.card.take() {
                    k.own.prefs.set(|p| *(if side == Left { &mut p.left_card } else { &mut p.right_card }) = c)
                }
            }
            _ => {}
        },
        Msg::Split(side, act) => {
            let room = room(cx.window());
            let w = if side == Left { cx.pointer().0 - room.x } else { room.right() - cx.pointer().0 };
            match act {
                Act::Drag => k.layout.share = Some((side, share_in(w / shared(room) * 100.0, room))),
                Act::Up => {
                    if let Some((_, v)) = k.layout.share.take() {
                        k.own.prefs.set(|p| *(if side == Left { &mut p.left_share } else { &mut p.right_share }) = v)
                    }
                }
                _ => {}
            }
        }
    }
}

/// The side of the canvas a point is the nearest to.
fn nearest(stage: Rect, x: f32, y: f32) -> Edge {
    let far = [(Edge::Bottom, stage.bottom() - y), (Edge::Top, y - stage.y), (Edge::Left, x - stage.x), (Edge::Right, stage.right() - x)];
    far.into_iter().min_by(|a, b| a.1.total_cmp(&b.1)).map_or(Edge::Bottom, |e| e.0)
}

pub fn is_upright(e: Edge) -> bool {
    matches!(e, Edge::Left | Edge::Right)
}

/// The menu of the window's bar.
pub fn menu(k: &Kalka) -> Vec<Item<crate::Msg>> {
    let one = |words, on, m| Item::new(t(words), crate::Msg::Layout(m)).tick(on);
    let p = &k.own.prefs;
    let mut v = vec![commands::item(k, Command::Wide).tick(k.is_wide()), Item::LINE, Item::title(t("Toolbar"))];
    v.extend([("Bottom", Edge::Bottom), ("Top", Edge::Top), ("Left", Edge::Left), ("Right", Edge::Right)].map(|(words, e)| one(words, p.tools == e, Msg::Tools(e))));
    if !k.is_wide() {
        for (name, side) in [("Left panel", Left), ("Right panel", Right)] {
            v.extend([Item::LINE, Item::title(t(name))]);
            v.extend([("Docked", Stand::Docked), ("Floating", Stand::Floating), ("Hidden", Stand::Hidden)].map(|(words, s)| one(words, k.stand(side) == s, Msg::Stand(side, s))))
        }
    }
    v.extend([Item::LINE, Item::new(t("Reset layout"), crate::Msg::Layout(Msg::Reset))]);
    v
}

/// The line at the edge of a column: thin, and easy to take. What takes it is on the side declared
/// before it, under the menus.
pub fn split(ui: &mut Ui<crate::Msg>, side: Side) {
    ui.stack(if side == Left { "split-left" } else { "split-right" }, bx().w(1.0).fill_h().bg(LINE), |ui| {
        let h = ui.window().1;
        ui.row("take", bx().size(6.0, h).float(Float::At(-5.0, 0.0)), |ui| {
            if ui.hot() || ui.held() {
                ui.rect("line", bx().size(1.0, h).bg(ACCENT).float(Float::At(5.0, 0.0)));
            }
        })
        .cursor(Cursor::SizeX)
        .on_drag(move |p| matches!(p.act, Act::Drag | Act::Up).then_some(crate::Msg::Layout(Msg::Split(side, p.act))));
    });
}

/// The ground of what stands over the canvas.
pub const fn isle(ground: Ink) -> Bx {
    bx().bg(ground).border(EDGE).round(12.0).floats().clip()
}

/// A panel over the canvas: a card with a head to carry it, or an island of the wide canvas.
pub fn over<'a>(k: &Kalka, ui: &mut Ui<'a, crate::Msg>, side: Side, at: Rect, body: impl FnOnce(&mut Ui<'a, crate::Msg>)) {
    let msg = crate::Msg::Layout;
    ui.col(if side == Left { "left-card" } else { "right-card" }, isle(PANEL).enter(Enter::From(if side == Left { -14.0 } else { 14.0 }, 0.0, 0.0)).size(at.w, at.h).pad(1.0).float(Float::At(at.x, at.y)), |ui| {
        if k.is_wide() {
            ui.col("in", bx().fill(), body);
            return;
        }
        ui.row("head", bx().fill_w().h(CARD_HEAD - 2.0).mid().gap(2.0).pads(0.0, 0.0, 4.0, 0.0), |ui| {
            ui.row("grip", bx().fill().mid().gap(6.0).pads(8.0, 0.0, 0.0, 0.0), |ui| {
                ui.icon(Icon::Grip, 12.0, INK_FAINT);
                ui.text(t(if side == Left { "Left panel" } else { "Right panel" }), txt(12.0).color(INK_MUTED));
            })
            .cursor(Cursor::Grab)
            .on_drag(move |p| Some(msg(Msg::Card(side, false, p))));
            ui.small_button("dock", if side == Left { Icon::SidebarLeft } else { Icon::SidebarRight }, false, msg(Msg::Stand(side, Stand::Docked))).tip(t("Dock"), "");
            ui.small_button("hide", Icon::EyeOff, false, msg(Msg::Stand(side, Stand::Hidden))).tip(t("Hide"), "");
        });
        ui.hline();
        ui.stack("in", bx().fill(), |ui| {
            ui.col("body", bx().fill(), body);
            let corner = if side == Left { at.w - 16.0 } else { 0.0 };
            ui.rect("corner", bx().size(14.0, 14.0).float(Float::At(corner, at.h - CARD_HEAD - 15.0)))
                .cursor(if side == Left { Cursor::SizeNwSe } else { Cursor::SizeNeSw })
                .on_drag(move |p| Some(msg(Msg::Card(side, true, p))));
        });
    });
}

/// The rail as an island, in the middle of the height.
pub fn rail_isle<'a>(ui: &mut Ui<'a, crate::Msg>, body: impl FnOnce(&mut Ui<'a, crate::Msg>)) {
    let h = ui.window().1 - ISLE_TOP - ISLE_FOOT;
    ui.col("rail-at", bx().size(ISLE_RAIL, h).justify(Align::Center).float(Float::At(GAP, ISLE_TOP)), |ui| {
        ui.col("isle", isle(BAR).enter(Enter::From(-14.0, 0.0, 0.06)).w(ISLE_RAIL).pad(1.0), body);
    });
}

/// The tools at their side of the canvas, or under the pointer that carries them.
pub fn tools<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, stage: Rect, view: impl FnOnce(&mut Ui<'a, crate::Msg>)) {
    let edge = k.own.prefs.tools;
    let wide = k.is_wide();
    if let Some(c) = k.layout.tools.as_ref().filter(|c| c.moves) {
        for (i, e) in [Edge::Bottom, Edge::Top, Edge::Left, Edge::Right].into_iter().enumerate() {
            let r = landing(e, stage);
            let hot = e == c.to;
            ui.rect(("zone", i), bx().size(r.w, r.h).round(12.0).bg(ACCENT.fade(if hot { 0.15 } else { 0.05 })).border(ACCENT.fade(if hot { 1.0 } else { 0.4 })).border_w(2.0).float(Float::At(r.x, r.y)));
        }
    }
    let spots = Spots::of(k, ui.window());
    // Upright on the wide canvas, they stand beside the island of their side.
    let beside_left = spots.left.map_or(GAP * 2.0 + ISLE_RAIL, |r| r.right() + GAP) + 4.0;
    let beside_right = stage.w - spots.right.map_or(stage.w - GAP, |r| r.x - GAP) + 4.0;
    // In the usual frame a floating panel may stand where they would.
    let left = if wide { beside_left } else { spots.left.map_or(0.0, |r| r.right() - stage.x + GAP).max(30.0) };
    let right = if wide { beside_right } else { spots.right.map_or(0.0, |r| stage.right() - r.x + GAP).max(18.0) };
    let place = match (k.layout.carried(), edge) {
        (Some((x, y)), _) => bx().pads((x - stage.x).max(0.0), (y - stage.y).max(0.0), 0.0, 0.0),
        (_, Edge::Bottom) => {
            // In a small window they keep off the islands of the corner.
            let left = if wide && stage.w < CROWDED { crate::with_ai::width(k) } else { 0.0 };
            bx().mid().justify(Align::End).pads(left, 0.0, 0.0, if wide { GAP } else { 18.0 })
        }
        (_, Edge::Top) => bx().mid().pads(0.0, if wide { ISLE_TOP + 12.0 } else { 30.0 }, 0.0, 0.0),
        (_, Edge::Left) => bx().justify(Align::Center).pads(left, 0.0, 0.0, 0.0),
        (_, Edge::Right) => bx().justify(Align::Center).align(Align::End).pads(0.0, 0.0, right, 0.0),
    };
    ui.col("bar", place.size(stage.w, stage.h).float(Float::At(0.0, 0.0)), view);
}

/// Where the tools can land, in the canvas.
fn landing(e: Edge, stage: Rect) -> Rect {
    let (w, h) = (stage.w, stage.h);
    match e {
        Edge::Bottom => Rect::new(w * 0.2, h - 68.0, w * 0.6, 56.0),
        Edge::Top => Rect::new(w * 0.2, 24.0, w * 0.6, 56.0),
        Edge::Left => Rect::new(24.0, h * 0.18, 56.0, h * 0.64),
        Edge::Right => Rect::new(w - 68.0, h * 0.18, 56.0, h * 0.64),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_card_stays_in_the_window() {
        let room = room((900.0, 560.0));
        let c = card_in(&Card { x: 5000.0, y: 5000.0, w: 4000.0, h: 10.0 }, room);
        assert!(c.x >= GAP && c.x + c.w <= room.w && c.y >= GAP && c.y + c.h <= room.h, "{c:?}");
        let c = card_in(&Card { x: -50.0, y: -50.0, w: 0.0, h: 9000.0 }, room);
        assert_eq!((c.x, c.y, c.w), (GAP, GAP, CARD.0));
        assert_eq!(c.y + c.h, room.h - GAP);
    }

    #[test]
    fn a_column_has_the_width_its_fields_need() {
        for w in [300.0, 900.0, 1440.0, 4000.0] {
            let room = room((w, 900.0));
            for share in [0.0, 22.0, 90.0] {
                assert!(share_in(share, room) * shared(room) / 100.0 >= COLUMN - 0.01)
            }
        }
    }

    #[test]
    fn the_tools_land_on_the_side_that_is_near() {
        let s = Rect::new(300.0, 50.0, 800.0, 600.0);
        assert_eq!([(700.0, 640.0), (700.0, 60.0), (310.0, 350.0), (1090.0, 350.0)].map(|(x, y)| nearest(s, x, y)), [Edge::Bottom, Edge::Top, Edge::Left, Edge::Right]);
    }
}
