// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The panel of the timeline: its bar, the ruler, a line for each layer that moves and, under the picked one, a
//! line for each property with its keys.
use super::edits::Pick;
use super::timeline::{Line, Msg, offered, shows, to_color};
use crate::shell::Pop;
use crate::words::say;
use crate::{Kalka, t};
use kalka_proto::keys::{Pace, Track, Value, What};
use kalka_doc::Id;
use kalka_proto::line::Row;
use kalka_proto::ready::{Part, Ready};
use crate::design::bits::Cards;
use crate::design::swatch::swatch;
use crate::design::write::Spot;
use kalka_style::Fill;
use kalka_style::value::show;
use kalka_ui::theme::*;
use kalka_ui::{Act, Align, Cursor, Enter, Float, Icon, Item, Look, Painter, Rect, Ui, bx, txt};

type U<'a> = Ui<'a, crate::Msg>;
const fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Proto(super::Msg::Line(m))
}

const HEAD: f32 = 40.0;
const RULER: f32 = 24.0;
const ROW: f32 = 32.0;
/// What plays again and again.
const LOOP: Ink = Ink::new(0x2c7a58, 0x2f8a63);
/// What leaves.
const EXIT: Ink = Ink::new(0xb4572f, 0xc2622f);
/// Room at both ends of a lane, so that the keys there are whole.
const END: f32 = 14.0;

/// Where a moment is in a lane.
#[derive(Clone, Copy)]
pub(super) struct Lane {
    pub names: f32,
    /// Its width without its ends, and how many milliseconds that is.
    wide: f32,
    long: f32,
    /// Where its moments start on the ruler, and where what goes on is cut: a scene has its place in the film.
    base: f32,
    stop: f32,
}
impl Lane {
    pub fn x(&self, ms: f32) -> f32 {
        END + (self.base + ms) / self.long * self.wide
    }
    /// Where what never ends does, in a lane so wide.
    fn end(&self, wide: f32) -> f32 {
        wide.min(self.x(self.stop - self.base))
    }
    /// How many milliseconds a point is.
    pub fn by(&self) -> f32 {
        self.long / self.wide
    }
}

fn seconds(ms: f32) -> String {
    format!("{:.2} s", ms / 1000.0)
}

/// The curve panel, and the least width that has room for it beside the lanes.
const SIDE: f32 = 196.0;
const WIDE: f32 = 700.0;
/// Under this one, the bar keeps what is needed most.
const NARROW: f32 = 480.0;
/// Under this one, only what plays, exports and closes.
const TIGHT: f32 = 400.0;

/// A line of the panel.
enum On {
    Layer,
    Property(What),
    /// What it shows moves by itself, and the layer is moved too.
    Film,
    /// Where the next property comes from.
    More,
}

pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut U<'a>, w: f32) {
    let Some(l) = k.timeline() else { return };
    let d = &k.now().edit.doc;
    let one = k.now().edit.one();
    let segment = l.segment(one);
    let side = segment.filter(|_| w >= WIDE);
    let wide = if side.is_some() { w - SIDE - 1.0 } else { w };
    let names = (wide * 0.36).clamp(244.0, 288.0);
    let lane = Lane { names, wide: (wide - names - 2.0 * END).max(40.0), long: l.long(), base: 0.0, stop: f32::MAX };
    let own = l.scene().map_or(lane, |i| Lane { base: l.base(), stop: (l.film().start(i) + l.film().all[i].long) as f32, ..lane });
    // Over the wide canvas it is an island: its corners are round, and nothing is above it.
    let isle = k.is_wide();
    ui.col("line", bx().fill().bg(PANEL).round(if isle { 11.0 } else { 0.0 }).clip().enter(Enter::From(0.0, 14.0, 0.0)), |ui| {
        if !isle {
            ui.hline()
        }
        head(k, ui, l, segment.filter(|_| (TIGHT..WIDE).contains(&w)).map(|s| s.2), w < NARROW);
        ui.hline();
        let empty = |ui: &mut U<'a>, words| {
            ui.row(words, bx().fill().center().pad_xy(24.0, 0.0), |ui| {
                ui.text(t(words), txt(13.0).color(INK_MUTED).center().wrap());
            });
        };
        if l.screen().is_none() {
            return empty(ui, "Select a frame, or a layer in one, to animate it.");
        }
        if l.rows().len() == 0 && l.scene().is_none() {
            empty(ui, "Select a layer of this frame to animate it.");
            return super::scenes_view::add(k, ui, l);
        }
        ui.row("body", bx().fill(), |ui| {
            ui.stack("time", bx().fill().clip(), |ui| {
                ui.col("lines", bx().fill(), |ui| {
                    ruler(ui, lane);
                    if l.scene().is_some() {
                        // What is of the whole film stays in place, whatever moves in the scene.
                        super::scenes_view::strip(k, ui, l, lane);
                        super::sounds_view::lines(k, ui, l, lane);
                        super::scenes_view::add(k, ui, l);
                        ui.hline()
                    }
                    let mut all: Vec<(&'a Row, On)> = vec![];
                    for r in l.rows() {
                        all.push((r, On::Layer));
                        if r.film > 0 && r.span.is_some() {
                            all.push((r, On::Film))
                        }
                        if one == Some(r.id) && !r.whole {
                            all.extend(What::ALL.iter().filter(|w| r.track(**w).is_some()).map(|w| (r, On::Property(*w))));
                            if !left(k, r).concat().is_empty() {
                                all.push((r, On::More))
                            }
                        }
                    }
                    let at = one.and_then(|i| all.iter().rposition(|x| x.0.id == i)).map(|i| (i, one.map_or(0, |x| ui.id_under(1, x))));
                    ui.about(one, |ui| {
                        ui.list("rows", bx().fill(), all.len(), ROW, at, |ui, i| match all[i] {
                            (r, On::Layer) => layer(ui, r, &d.layer_name(r.id), one == Some(r.id), own),
                            (r, On::Property(w)) => property(k, ui, l, r, w, own),
                            (r, On::Film) => film(ui, r, own),
                            (r, On::More) => more(k, ui, r),
                        });
                    });
                    if l.scene().is_none() {
                        super::scenes_view::add(k, ui, l)
                    }
                });
                // Over the lines, and in nobody's way.
                let x = names + lane.x(l.time());
                ui.paint("playhead", bx().fill().float(Float::At(0.0, 0.0)), move |p, r| {
                    p.fill(Rect::new(r.x + x - 0.5, r.y + 8.0, 1.0, r.h), ACCENT);
                    p.round(Rect::new(r.x + x - 5.0, r.y + 1.0, 10.0, 12.0), 3.5, ACCENT)
                });
            });
            if let Some((_, _, now)) = side {
                ui.vline();
                super::curve::view(ui, now)
            }
        });
    })
    .on_pointer(|p| (p.act == Act::Down).then_some(msg(Msg::Hand(true))))
    .on_leave(msg(Msg::Hand(false)));
}

/// What plays it.
fn head<'a>(k: &'a Kalka, ui: &mut U<'a>, l: &'a Line, now: Option<Pace>, narrow: bool) {
    let moves = l.ends() > 0.0;
    let one = k.now().edit.one();
    let can_record = one.and_then(|i| l.row(i)).is_some_and(|r| !r.whole) && k.design.picked().is_some_and(|s| !s.is_board());
    ui.row("head", bx().fill_w().h(HEAD).mid().gap(4.0).pad_xy(8.0, 0.0), |ui| {
        ui.small_button("start", Icon::ToStart, false, msg(Msg::ToStart)).tip(t("Back to the start"), "");
        let (icon, tip) = if l.is_playing() { (Icon::Pause, "Pause") } else { (Icon::Play, "Play") };
        let on = ui.row("play", bx().size(28.0, 28.0).center().round(14.0).bg(if moves { ACCENT } else { FIELD }).hover(if moves { ACCENT_HOVER } else { FIELD }), |ui| {
            ui.row(tip, bx().enter(Enter::Pop), |ui| _ = ui.icon(icon, 13.0, if moves { Ink::WHITE } else { INK_OFF }));
        });
        if moves {
            on.tip(t(tip), "").on_click(msg(Msg::Play));
        } else {
            on.tip(t("Nothing moves yet: give a property a key."), "");
        }
        ui.small_button("again", Icon::Reload, l.is_again(), msg(Msg::Again)).tip(t("Play again and again"), "");
        ui.space(6.0);
        // Figures of one width: the end does not dance while it plays.
        ui.row("now", bx().w(46.0).justify(Align::End), |ui| _ = ui.text(seconds(l.time()), txt(12.0).mono()));
        if !narrow {
            ui.text(format!("/ {}", seconds(l.ends())), txt(12.0).mono().color(INK_FAINT));
            ui.space(8.0);
            let words = |s: f32| format!("×{}", show(s, 2));
            let all = SPEEDS.iter().map(|s| Item::new(words(*s), msg(Msg::Speed(*s))).on(*s == l.speed())).collect();
            choice(k, ui, Pick::Speed, 68.0, &words(l.speed()), all)
        }
        ui.push();
        // Beside the lanes when there is room.
        if let Some(now) = now {
            let all = Pace::ALL.iter().map(|p| Item::new(t(p.label()), msg(Msg::Pace(*p))).on(p.is_same_kind(now))).collect();
            choice(k, ui, Pick::Pace, if narrow { 108.0 } else { 156.0 }, t(now.label()), all);
            ui.space(4.0)
        }
        if can_record {
            let on = l.is_recording();
            ui.row("record", bx().size(24.0, 24.0).center().round(7.0).bg(if on { ACCENT_SOFT } else { Ink::CLEAR }).hover(if on { ACCENT_SOFT } else { HOVER }), |ui| {
                let full = ui.ease("full", if on { 1.0 } else { 0.0 }, 0.16);
                ui.paint("sign", bx().size(14.0, 14.0), move |p, r| {
                    p.round(r.grown(-1.0), 6.0, DANGER);
                    let hole = 4.6 * (1.0 - full);
                    let (x, y) = r.center();
                    if hole > 0.1 {
                        p.round(Rect::new(x - hole, y - hole, 2.0 * hole, 2.0 * hole), hole, PANEL)
                    }
                });
            })
            .tip(t("Record a gesture: drag the layer"), "")
            .on_click(msg(Msg::Record));
        }
        if moves && !kalka_here::BROWSER {
            ui.small_button("film", Icon::Video, false, crate::export::film_of_timeline()).tip(t("Export video"), "");
        }
        ui.small_button("close", Icon::Close, false, msg(Msg::Close)).tip(t("Close the timeline"), "Esc");
    });
}
const SPEEDS: [f32; 4] = [0.25, 0.5, 1.0, 2.0];

fn choice(k: &Kalka, ui: &mut U, pick: Pick, w: f32, shown: &str, all: Vec<Item<crate::Msg>>) {
    let at = Pop::Proto(pick);
    let open = k.pop == Some(at);
    ui.stack(pick, bx().w(w).h(28.0), |ui| {
        ui.choice("v", shown, crate::Msg::Pop((!open).then_some(at)));
        if open {
            ui.menu("menu", Float::Under(4.0), w.max(120.0), all, crate::Msg::Pop(None))
        }
    });
}

/// The properties the layer could have keys for and has not.
fn left(k: &Kalka, r: &Row) -> [Vec<What>; 2] {
    k.design.picked().map(offered).unwrap_or_default().map(|all| all.into_iter().filter(|w| r.track(*w).is_none()).collect())
}
fn sign(w: What) -> Icon {
    match w {
        What::Position => Icon::Free,
        What::Scale => Icon::Scale,
        What::Rotation => Icon::Rotate,
        What::Tilt => Icon::Panels,
        What::Size => Icon::Resize,
        What::Opacity => Icon::Opacity,
        What::Blur => Icon::Drop,
        What::Fill | What::Ink => Icon::Palette,
        What::Radius => Icon::RoundCorner,
        What::Shadow => Icon::LayersTwo,
        What::Spacing => Icon::Spacing,
        What::Draw => Icon::Pen,
    }
}
fn more(k: &Kalka, ui: &mut U, r: &Row) {
    let at = Pop::Proto(Pick::Property);
    let open = k.pop == Some(at);
    ui.stack("more", bx().h(ROW).pads(20.0, 2.0, 0.0, 2.0), |ui| {
        ui.row("add", bx().h(28.0).mid().gap(6.0).pads(6.0, 0.0, 10.0, 0.0).round(8.0).hover(HOVER), |ui| {
            ui.icon(Icon::Plus, 12.0, INK_MUTED);
            ui.text(t("Add a property"), txt(12.0).color(INK_MUTED));
        })
        .on_click(crate::Msg::Pop((!open).then_some(at)));
        if open {
            let mut all = vec![];
            for (name, list) in ["Motion", "Appearance"].into_iter().zip(left(k, r)) {
                if !list.is_empty() {
                    all.push(Item::title(t(name)));
                    all.extend(list.into_iter().map(|w| Item::new(t(w.label()), msg(Msg::Add(w))).icon(sign(w))))
                }
            }
            let ways = super::timeline::ways(k);
            if !ways.is_empty() {
                all.push(Item::title(t("Follow a path")));
                all.extend(ways.into_iter().map(|(id, name)| Item::new(name, msg(Msg::Along(id))).icon(Icon::Pen)))
            }
            ui.menu("menu", Float::Under(4.0), 184.0, all, crate::Msg::Pop(None))
        }
    });
}

fn ruler(ui: &mut U, lane: Lane) {
    ui.row("ruler", bx().fill_w().h(RULER), |ui| {
        ui.rect("corner", bx().w(lane.names).fill_h());
        ui.paint("ticks", bx().fill(), move |p, r| {
            // About ten of them, whatever the length.
            let step = [500.0, 1000.0, 2000.0, 5000.0, 10_000.0].into_iter().find(|s| lane.long / s <= 12.0 && lane.wide * s / lane.long > 26.0).unwrap_or(10_000.0);
            let (style, small) = (txt(11.0).color(INK_FAINT), step / 5.0);
            for i in 0..=(lane.long / small) as usize {
                let ms = i as f32 * small;
                let x = r.x + lane.x(ms);
                let whole = i % 5 == 0;
                p.fill(Rect::new(x - 0.5, r.bottom() - if whole { 6.0 } else { 3.0 }, 1.0, if whole { 6.0 } else { 3.0 }), if whole { INK_OFF } else { EDGE });
                if whole {
                    let words = show(ms / 1000.0, 1);
                    let w = p.width(&words, style);
                    p.words(&words, style, x - w / 2.0, r.y + 2.0);
                }
            }
        })
        .cursor(Cursor::SizeX)
        .on_pointer(move |p| matches!(p.act, Act::Down | Act::Drag).then(|| msg(Msg::Seek((p.x - END) * lane.by()))));
    });
    ui.hline()
}

/// A layer and when it plays, as a bar to move and to pull longer by its end.
fn layer<'a>(ui: &mut U<'a>, r: &'a Row, name: &str, picked: bool, lane: Lane) {
    let id = r.id;
    ui.row(("layer", id), bx().fill_w().h(ROW).bg(if picked { FIELD } else { Ink::CLEAR }), |ui| {
        ui.row("name", bx().w(lane.names).fill_h().mid().pads(12.0, 0.0, 8.0, 0.0).hover(if picked { Ink::CLEAR } else { HOVER }), |ui| {
            let style = txt(13.0).fill();
            ui.text(name, if picked { style.medium() } else { style.color(INK_MUTED) });
        })
        .on_press(move |_| msg(Msg::Pick(id)));
        ui.stack("lane", bx().fill(), |ui| {
            let Some(s) = &r.span else { return band(ui, r, lane) };
            let (a, b) = (lane.x(s.start as f32), lane.x(s.end as f32));
            let endless = r.is_endless();
            if endless && kalka_proto::ready::leaving(&r.tracks).is_none() {
                // It goes on past its first turn.
                ui.paint("goes on", bx().fill().float(Float::At(0.0, 0.0)), move |p, r| p.round(Rect::new(r.x + b - 10.0, r.y + 6.0, (lane.end(r.w) - b + 10.0).max(0.0), 20.0), 0.0, LOOP.fade(0.18)));
            }
            if r.tail > 0 {
                // Its words or letters end one after the other.
                let (last, ink) = (lane.x((s.end + r.tail) as f32), if endless { LOOP } else { ACCENT });
                ui.paint("in turn", bx().fill().float(Float::At(0.0, 0.0)), move |p, r| p.round(Rect::new(r.x + a, r.y + 6.0, (last - a).min(r.w - a).max(0.0), 20.0), 10.0, ink.fade(0.22)));
            }
            let (ground, over, ink) = if endless {
                (LOOP, LOOP, Ink::WHITE)
            } else if picked { (ACCENT, ACCENT_HOVER, Ink::WHITE) } else { (PILL, FIELD_HOVER, INK_MUTED) };
            let by = lane.by();
            let parts = kalka_proto::ready::parts(r);
            if parts.len() > 1 {
                return in_parts(ui, id, parts, r, picked, lane);
            }
            ui.row("bar", bx().size((b - a).max(8.0), 20.0).mid().pads(10.0, 0.0, 0.0, 0.0).round(10.0).bg(ground).hover(over).clip().float(Float::At(a, 6.0)), |ui| {
                if endless {
                    ui.icon(Icon::Reload, 11.0, ink);
                    ui.space(5.0)
                }
                let own = || r.own.first().map_or("", |p| &p.name);
                let words = r.preset.map_or_else(own, |m| t(m.preset.label()));
                // The start of a word says nothing.
                let fits = b - a > 24.0 + 6.0 * words.chars().count() as f32;
                ui.text(if fits { words } else { "" }, txt(11.0).color(ink).fill());
                let hot = ui.hot() || ui.held();
                ui.row("end", bx().size(10.0, 20.0).center(), |ui| {
                    if hot {
                        ui.rect("grip", bx().size(2.0, 8.0).round(1.0).bg(ink.fade(0.7)));
                    }
                })
                .cursor(Cursor::SizeX)
                .on_pointer(move |p| Some(msg(Msg::Bar(id, true, p, by))).filter(|_| gesture(p.act)));
            })
            .cursor(Cursor::Grab)
            .on_pointer(move |p| Some(msg(Msg::Bar(id, false, p, by))).filter(|_| gesture(p.act)));
        });
    });
}
/// Under a layer that is moved, what it shows and that moves by itself.
fn film(ui: &mut U, r: &Row, lane: Lane) {
    ui.row(("film", r.id), bx().fill_w().h(ROW), |ui| {
        ui.rect("name", bx().w(lane.names).fill_h());
        ui.stack("lane", bx().fill(), |ui| band(ui, r, lane));
    });
}
/// How long an object or an animation goes before it starts over: pulled by its end, it goes slower or faster.
fn band(ui: &mut U, r: &Row, lane: Lane) {
    if r.film == 0 {
        return;
    }
    let (id, by) = (r.id, lane.by());
    let (a, b) = (lane.x(0.0), lane.x(r.film as f32));
    ui.paint("goes on", bx().fill().float(Float::At(0.0, 0.0)), move |p, r| {
        p.round(Rect::new(r.x + b - 10.0, r.y + 6.0, (lane.end(r.w) - b + 10.0).max(0.0), 20.0), 0.0, LOOP.fade(0.18));
        // Where it starts over.
        let turn = b - a;
        for i in 2..((lane.end(r.w) - a) / turn.max(8.0)) as usize + 1 {
            p.fill(Rect::new(r.x + a + turn * i as f32 - 0.5, r.y + 10.0, 1.0, 12.0), LOOP.fade(0.6))
        }
    });
    ui.row("bar", bx().size((b - a).max(12.0), 20.0).mid().pads(10.0, 0.0, 0.0, 0.0).round(10.0).bg(LOOP).clip().float(Float::At(a, 6.0)), |ui| {
        ui.icon(Icon::Reload, 11.0, Ink::WHITE);
        ui.space(5.0);
        ui.push();
        ui.row("end", bx().size(10.0, 20.0).center(), |ui| _ = ui.rect("grip", bx().size(2.0, 8.0).round(1.0).bg(Ink::WHITE.fade(0.7))))
            .cursor(Cursor::SizeX)
            .tip(t("Speed"), "")
            .on_pointer(move |p| Some(msg(Msg::Film(id, p, by))).filter(|_| gesture(p.act)));
    });
}
/// The bar of a layer that comes, goes on and leaves: each has its colour, and they are moved together.
fn in_parts(ui: &mut U, id: Id, parts: Vec<(std::ops::Range<u32>, Part)>, r: &Row, picked: bool, lane: Lane) {
    let by = lane.by();
    let (Some(from), Some(to)) = (parts.iter().map(|p| p.0.start).min(), parts.iter().map(|p| p.0.end).max()) else { return };
    let left = lane.x(from as f32);
    ui.stack("bar", bx().size((lane.x(to as f32) - left).max(8.0), 20.0).float(Float::At(left, 6.0)), |ui| {
        let hot = ui.hot() || ui.held();
        let last = parts.len() - 1;
        for (i, (s, part)) in parts.iter().enumerate() {
            let (a, b) = (lane.x(s.start as f32) - left, lane.x(s.end as f32) - left);
            let (ground, ink) = match part {
                Part::Entrance if picked => (if hot { ACCENT_HOVER } else { ACCENT }, Ink::WHITE),
                Part::Entrance => (if hot { FIELD_HOVER } else { PILL }, INK_MUTED),
                Part::Loop => (LOOP, Ink::WHITE),
                Part::Exit => (EXIT, Ink::WHITE),
            };
            let name = match part {
                Part::Entrance => kalka_proto::ready::coming(&r.tracks).map(|p| p.label()),
                Part::Loop => Ready::LOOPS.into_iter().find(|x| x.is_on(&r.tracks)).map(Ready::label),
                Part::Exit => kalka_proto::ready::leaving(&r.tracks).map(|x| x.0.label()),
            };
            let gap = if i == last { 0.0 } else { 2.0 };
            ui.row(*part, bx().size((b - a - gap).max(6.0), 20.0).mid().gap(5.0).pads(8.0, 0.0, 4.0, 0.0).round(10.0).bg(ground).clip().float(Float::At(a, 0.0)), |ui| {
                if *part == Part::Loop {
                    ui.icon(Icon::Reload, 11.0, ink);
                }
                // The start of a word says nothing: its colour does.
                let words = name.map_or("", |n| t(n));
                if b - a - gap > 24.0 + 6.0 * words.chars().count() as f32 {
                    ui.text(words, txt(11.0).color(ink).fill());
                }
            });
        }
        ui.row("end", bx().size(10.0, 20.0).center().float(Float::At(lane.x(to as f32) - left - 10.0, 0.0)), |ui| {
            if hot {
                ui.rect("grip", bx().size(2.0, 8.0).round(1.0).bg(Ink::WHITE.fade(0.7)));
            }
        })
        .cursor(Cursor::SizeX)
        .on_pointer(move |p| Some(msg(Msg::Bar(id, true, p, by))).filter(|_| gesture(p.act)));
    })
    .cursor(Cursor::Grab)
    .on_pointer(move |p| Some(msg(Msg::Bar(id, false, p, by))).filter(|_| gesture(p.act)));
}
pub(super) fn gesture(a: Act) -> bool {
    matches!(a, Act::Down | Act::Drag | Act::Up)
}

/// The numbers of a property that one can type, each with its letter and its unit. A color has a square.
fn fields(w: What) -> &'static [(&'static str, &'static str)] {
    match w {
        What::Position => &[("X", ""), ("Y", "")],
        What::Size => &[("W", ""), ("H", "")],
        What::Tilt => &[("X", "°"), ("Y", "°")],
        What::Opacity | What::Scale | What::Draw => &[("", "%")],
        What::Rotation => &[("", "°")],
        What::Blur | What::Radius | What::Spacing => &[("", "px")],
        What::Shadow => &[("", "")],
        What::Fill | What::Ink => &[],
    }
}
/// A property: its value where the playhead is, which becomes a key when it is changed, and its keys.
fn property<'a>(k: &'a Kalka, ui: &mut U<'a>, l: &'a Line, r: &'a Row, what: What, lane: Lane) {
    let now = l.ms().round();
    let track = r.track(what);
    let is_here = track.is_some_and(|t| t.keys.iter().any(|k| k.at == now as u32));
    ui.row(("property", what), bx().fill_w().h(ROW), |ui| {
        ui.row("value", bx().w(lane.names).fill_h().mid().gap(4.0).pads(4.0, 0.0, 6.0, 0.0), |ui| {
            let hot = ui.hot();
            ui.row("away", bx().size(18.0, 24.0).center(), |ui| {
                if hot {
                    ui.row("on", bx().size(18.0, 18.0).center().round(6.0).hover(HOVER), |ui| _ = ui.icon(Icon::Minus, 11.0, INK_MUTED)).tip(t("Remove this property"), "").on_click(msg(Msg::Remove(what)));
                }
            });
            ui.text(t(what.label()), txt(12.0).color(INK_LABEL).fill());
            let v = r.value(what, now);
            let all = fields(what);
            if all.is_empty() {
                color(k, ui, what, v)
            }
            for (i, (label, unit)) in all.iter().enumerate() {
                let look = Look { label, unit, ..Look::default() };
                ui.row(("number", i), bx().w(if all.len() > 1 { 60.0 } else { 74.0 }), |ui| {
                    ui.value("v", &show(v[i] * shows(what), 1), look, move |e| msg(Msg::Number(what, i, e)));
                });
            }
            let tip = if is_here { "Remove this key" } else { "Add a key here" };
            ui.small_button("key", if is_here { Icon::Diamond } else { Icon::DiamondPlus }, is_here, msg(Msg::Toggle(what))).tip(t(tip), "");
        });
        ui.stack("lane", bx().fill(), |ui| {
            let Some(track) = track else { return };
            let heights = Heights::of(track);
            ui.paint("curve", bx().fill().float(Float::At(0.0, 0.0)), move |p, at| curve(p, at, track, lane));
            for k in &track.keys {
                let at = k.at;
                let chosen = l.chosen() == Some((what, at));
                // The one dragged stays itself to the pointer, whatever its moment.
                let was = l.dragged().filter(|d| d.0 == what && l.chosen() == Some((what, at))).map_or(at, |d| d.1);
                let by = lane.by();
                let tip = say("{0}, key at {1}", &[&t(what.label()), &seconds(at as f32)]);
                ui.stack(("key", was), bx().size(18.0, 18.0).enter(Enter::Pop).float(Float::At(lane.x(at as f32) - 9.0, ROW * heights.at(k.v) - 9.0)), |ui| {
                    let hot = ui.hot() || ui.held();
                    let side = ui.ease("side", if hot || chosen { 10.0 } else { 8.0 }, 0.12);
                    ui.paint("sign", bx().fill(), move |p, r| {
                        diamond(p, r.center(), side + 4.0, PANEL);
                        diamond(p, r.center(), side, if chosen { INK } else { ACCENT })
                    });
                })
                .tip(tip, "")
                .cursor(Cursor::Grab)
                .on_pointer(move |p| Some(msg(Msg::Key(what, was, p, by))).filter(|_| gesture(p.act)));
            }
        });
    });
}
/// The color where the playhead is. The one of the picker, over the panel, becomes a key.
fn color(k: &Kalka, ui: &mut U, what: What, v: Value) {
    let c = to_color(v);
    let f = Fill { opacity: c.a, ..Fill::solid(c.opaque()) };
    let x = Spot::key(what);
    let at = Pop::Design(crate::design::Pop::Paint(x));
    let open = k.pop == Some(at);
    ui.stack("color", bx().size(22.0, 22.0), |ui| {
        ui.paint("square", bx().fill(), {
            let f = f.clone();
            move |p, r| swatch(p, r, 6.0, &f)
        })
        .tip(c.css(), "")
        .on_click(crate::Msg::Pop((!open).then_some(at)));
        if let Some(s) = k.design.picked().filter(|_| open) {
            crate::design::picker::view(ui, Cards::new(k, s), x, &f)
        }
    });
}
/// A square on its corner: a line as long as it is wide.
fn diamond(p: &mut Painter, (x, y): (f32, f32), side: f32, ink: Ink) {
    let h = side / 2.0 * std::f32::consts::FRAC_1_SQRT_2;
    p.line((x - h, y - h), (x + h, y + h), side, ink)
}

/// How high the values of a track are in its lane, the lowest to the highest.
struct Heights {
    part: usize,
    from: f32,
    wide: f32,
}
impl Heights {
    /// Of a value in parts, the lane shows the one that changes most.
    fn of(t: &Track) -> Heights {
        let all = (0..t.what.parts()).map(|part| {
            let v = || t.keys.iter().map(|k| k.v[part]);
            let from = v().fold(f32::MAX, f32::min);
            Heights { part, from, wide: v().fold(f32::MIN, f32::max) - from }
        });
        all.reduce(|a, b| if b.wide > a.wide { b } else { a }).unwrap_or(Heights { part: 0, from: 0.0, wide: 0.0 })
    }
    fn at(&self, v: Value) -> f32 {
        if self.wide == 0.0 { 0.5 } else { 0.72 - 0.44 * (v[self.part] - self.from) / self.wide }
    }
}
/// What the property does between its keys, so that the way it goes is seen.
fn curve(p: &mut Painter, r: Rect, t: &Track, lane: Lane) {
    let h = Heights::of(t);
    let spot = |ms: f32| (r.x + lane.x(ms), r.y + r.h * h.at(t.value(ms)));
    p.scene.push_clip(r);
    for k in t.keys.windows(2) {
        let (a, b) = (k[0].at as f32, k[1].at as f32);
        let steps = (lane.wide * (b - a) / lane.long / 3.0).clamp(8.0, 64.0) as usize;
        let mut from = spot(a);
        for i in 1..=steps {
            // Just before the end: what holds, then jumps, is drawn as a step.
            let ms = if i == steps { b - 0.01 } else { a + (b - a) * i as f32 / steps as f32 };
            let to = spot(ms);
            p.line(from, to, 1.5, ACCENT.fade(0.7));
            from = to
        }
        p.line(from, spot(b), 1.5, ACCENT.fade(0.7))
    }
    p.scene.pop_clip()
}
