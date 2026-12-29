// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The picker: a colour, a gradient or a picture, beside the panel.
use super::bind;
use super::bits::*;
use super::paints::{hex_field, percent_field};
use super::write::{Act, Pen, Prop, Spot};
use super::{Inner, Msg, State, look, reel, swatch};
use crate::{Kalka, t};
use kalka_style::color::{Format, Hsv};
use kalka_style::paint::ADJUST;
use kalka_style::value::show;
use kalka_style::{Fill, Kind, Rgba, Scale};
use kalka_ui::theme::*;
use kalka_ui::{Act as Hand, Field, Float, Icon, Item, Key, Look, Mods, Rect, bx, txt};

/// Something one drags in the picker.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Slide {
    Shade,
    Hue,
    Alpha,
    /// A stop of the gradient.
    Stop(usize),
    Adjust(usize),
}

const GRADIENTS: [Kind; 4] = [Kind::Linear, Kind::Radial, Kind::Angular, Kind::Diamond];
pub fn kind_name(k: Kind) -> &'static str {
    match k {
        Kind::Solid => "Solid",
        Kind::Linear => "Linear",
        Kind::Radial => "Radial",
        Kind::Angular => "Angular",
        Kind::Diamond => "Diamond",
        Kind::Image => "Image",
        Kind::Video => "Video",
        Kind::Other => "Pattern",
    }
}

/// The colour being changed: the paint's, or the one of the stop that is picked.
fn stop_of(d: &State, f: &Fill) -> Option<usize> {
    f.kind.is_gradient().then(|| d.stop.min(f.stops.len().saturating_sub(1)))
}
fn color_of(f: &Fill, stop: Option<usize>) -> Rgba {
    stop.and_then(|i| f.stops.get(i)).map_or(f.ink(), |s| s.color)
}
/// Grey has no hue and black no shade: what the person was on is kept while it still gives the colour.
fn hsv_of(d: &State, c: Rgba) -> Hsv {
    if Rgba::from(d.hsv) == c.opaque() { d.hsv } else { Hsv::from(c) }
}
pub fn recolor(f: &mut Fill, stop: Option<usize>, c: Rgba, alpha: bool) {
    match stop.and_then(|i| f.stops.get_mut(i)) {
        Some(s) => s.color = if alpha { c } else { c.with_alpha(s.color.a) },
        None => {
            f.follows = None;
            f.color = c.opaque();
            if alpha {
                f.opacity = c.a
            }
        }
    }
}

pub fn slide(k: &mut Kalka, x: Spot, what: Slide, at: (f32, f32), last: bool) {
    let Some(f) = k.design.hand().seen.as_ref().and_then(|s| s.paint(x)) else { return };
    let stop = stop_of(&k.design, &f);
    let now = color_of(&f, stop);
    let mut hsv = hsv_of(&k.design, now);
    match what {
        Slide::Shade => (hsv.s, hsv.v) = (at.0, 1.0 - at.1),
        Slide::Hue => hsv.h = at.0 * 360.0,
        _ => {}
    }
    k.design.hsv = hsv;
    let mut picked = k.design.stop;
    k.redesign("Change a color", !last, |p: &mut Pen| {
        p.paint(x, |f| match what {
            Slide::Shade | Slide::Hue => recolor(f, stop, Rgba::from(hsv), false),
            Slide::Alpha => match stop.and_then(|i| f.stops.get_mut(i)) {
                Some(s) => s.color.a = (at.0 * 100.0).round() / 100.0,
                None => f.opacity = (at.0 * 100.0).round() / 100.0,
            },
            Slide::Stop(i) => {
                // A stop dragged over another one takes its rank.
                if i < f.stops.len() {
                    let mut s = f.stops.remove(i);
                    s.at = (at.0 * 100.0).round() / 100.0;
                    picked = f.stops.iter().filter(|o| o.at < s.at || o.at == s.at && s.at > 0.5).count();
                    f.stops.insert(picked, s)
                }
            }
            Slide::Adjust(i) => {
                let v = (at.0 * 200.0 - 100.0).round();
                // The middle is easy to come back to.
                f.adjust[i] = if v.abs() < 4.0 { 0.0 } else { v / 100.0 }
            }
        })
    });
    k.design.stop = picked;
}

/// A colour typed in a field.
pub fn type_color(k: &mut Kalka, x: Spot, stop: Option<usize>, words: &str) {
    let Some((c, alpha)) = Rgba::typed(words) else { return };
    let Some(f) = k.design.hand().seen.as_ref().and_then(|s| s.paint(x)) else { return };
    let was = color_of(&f, stop);
    if f.follows.is_some() && bind::is_name(k, bind::Slot::Color(x), words) {
        return;
    }
    if f.follows.is_none() && c.opaque() == was.opaque() && (!alpha || c.a == was.a) {
        return;
    }
    k.redesign("Change a color", false, |p| p.paint(x, |f| recolor(f, stop, c, alpha)))
}
/// One number of the colour, or its hue.
pub fn type_part(k: &mut Kalka, x: Spot, part: Option<usize>, edit: &kalka_ui::Edit) {
    let Some(f) = k.design.hand().seen.as_ref().and_then(|s| s.paint(x)) else { return };
    let stop = stop_of(&k.design, &f);
    let now = color_of(&f, stop);
    let hsv = hsv_of(&k.design, now);
    let shown = match part {
        Some(i) => now.fields(k.design.format).get(i).and_then(|v| v.parse().ok()).unwrap_or(0.0),
        None => hsv.h,
    };
    let to = match edit {
        kalka_ui::Edit::Done(s) => match kalka_style::value::typed(s) {
            Some(n) if n.round() != shown.round() => n,
            _ => return,
        },
        kalka_ui::Edit::Step(by) => shown + by,
        _ => return,
    };
    let c = match part {
        Some(i) => now.with_field(k.design.format, i, to),
        None => {
            k.design.hsv = Hsv { h: to.clamp(0.0, 360.0), ..hsv };
            Rgba::from(k.design.hsv)
        }
    };
    k.redesign("Change a color", false, |p| p.paint(x, |f| recolor(f, stop, c, false)))
}

/// Tells where the pointer is on something one drags, from 0 to 1. `side` is what a knob takes at each end.
fn dragged(on: kalka_ui::On<'_, '_, crate::Msg>, x: Spot, what: Slide, side: f32) {
    on.on_pointer(move |p| {
        let part = |v: f32, long: f32| ((v - side) / (long - 2.0 * side).max(1.0)).clamp(0.0, 1.0);
        matches!(p.act, Hand::Down | Hand::Drag | Hand::Up).then(|| msg(Msg::Slide(x, what, (part(p.x, p.rect.w), part(p.y, p.rect.h)), p.act == Hand::Up)))
    });
}

pub fn view(ui: &mut U, c: Cards, x: Spot, f: &Fill) {
    // A shadow, a guide and a page have one plain colour.
    let fills = matches!(x.list, super::write::List::Fills | super::write::List::Behind | super::write::List::Strokes) && c.s.count > 0;
    ui.popover("picker", Float::BesideLeft(18.0), bx().w(242.0).pad(9.0).gap(8.0), CLOSE, |ui| {
        if fills {
            ui.row("kinds", bx().fill_w().mid().gap(2.0), |ui| {
                let mut kinds = vec![(Icon::Square, "Solid", Kind::Solid, f.kind == Kind::Solid), (Icon::Opacity, "Gradient", if f.kind.is_gradient() { f.kind } else { Kind::Linear }, f.kind.is_gradient()), (Icon::Image, "Image", Kind::Image, f.kind == Kind::Image)];
                if reel::offers(x, f) {
                    kinds.push((Icon::Video, "Video", Kind::Video, f.kind == Kind::Video))
                }
                for (icon, tip, k, on) in kinds {
                    small(ui, icon, tip, on, act(Act::Kind(x, k)))
                }
                ui.push();
                ui.stack("blend", bx(), |ui| {
                    let is = c.is_open_in(Inner::Blend);
                    mode(ui, Icon::Drop, "Blend mode", !f.blend.is_plain(), msg(Msg::Inner((!is).then_some(Inner::Blend))));
                    if is {
                        ui.menu("menu", Float::UnderRight(4.0), 180.0, look::blends(Some(f.blend), false, |b| Act::PaintBlend(x, b)), close_inner())
                    }
                });
            });
        }
        match f.kind {
            k if k.is_media() => return image(ui, c, x, f),
            Kind::Other => {
                ui.text(t("This paint is kept as it came"), txt(13.0).color(INK_MUTED).wrap());
                return;
            }
            _ => {}
        }
        if f.kind.is_gradient() {
            gradient(ui, c, x, f)
        }
        color(ui, c, x, f)
    });
}

/// How wide the bar of a gradient is. A stop stays inside it at both ends.
const BAR: f32 = 224.0;
fn gradient(ui: &mut U, c: Cards, x: Spot, f: &Fill) {
    let at = stop_of(&c.k.design, f);
    line(ui, "kind", |ui| {
        choice_in(ui, c, t(kind_name(f.kind)), Inner::Kind, || one_of(&GRADIENTS, Some(f.kind), kind_name, |k| Act::Kind(x, k)));
        if matches!(f.kind, Kind::Linear | Kind::Angular) {
            number_as(ui, Prop::Angle(x), Some(f.angle), Look { unit: "°", ..with(Icon::Rotated) })
        } else {
            ui.rect("none", bx().fill_w().h(28.0));
        }
    });
    if f.kind == Kind::Diamond {
        ui.text(t("Browsers draw a diamond as a round gradient."), txt(12.0).line(16.0).color(INK_MUTED).wrap());
    }
    ui.stack("bar", bx().size(BAR, 24.0), |ui| {
        let one = f.clone();
        // A press on the bar adds a stop there.
        ui.paint("ground", bx().fill(), move |p, r| swatch::bar(p, r, 4.0, true, |k| one.color_at((k * BAR - 7.0) / (BAR - 14.0)))).on_press(move |p| msg(Msg::NewStop(x, ((p.x - 7.0) / (BAR - 14.0)).clamp(0.0, 1.0))));
        for (i, s) in f.stops.iter().enumerate() {
            let (color, on) = (s.color, at == Some(i));
            ui.paint(("stop", i), bx().size(14.0, 14.0).float(Float::At(s.at * (BAR - 14.0), 5.0)), move |p, r| {
                p.scene.shadow(r.moved(0.0, 1.0), 4.0, 5.0, kalka_ui::Color(0x00000080));
                p.round(r.grown(if on { 1.0 } else { 0.0 }), 4.0, kalka_ui::Ink::WHITE);
                p.scene.rounded(r.grown(-2.0), [2.0; 4], swatch::color(color.opaque()), 0.0, kalka_ui::Color::CLEAR)
            })
            .on_pointer(move |p| {
                // The stop moves with the hand: from where it was pressed, in the window.
                let to = (p.rect.x + p.x) / (BAR - 14.0);
                match p.act {
                    Hand::Down => Some(msg(Msg::HoldStop(i, to))),
                    Hand::Drag | Hand::Up => Some(msg(Msg::MoveStop(x, to, p.act == Hand::Up))),
                    _ => None,
                }
            });
        }
    });
    ui.row("stops", bx().fill_w().h(24.0).mid(), |ui| {
        label(ui, "Stops");
        ui.push();
        small(ui, Icon::Plus, "Add a stop", false, msg(Msg::NewStop(x, widest(f))))
    });
    for (i, s) in f.stops.iter().enumerate() {
        ui.row(("row", i), bx().fill_w().h(28.0).mid().gap(6.0), |ui| {
            let ground = |w: f32| bx().w(w).round(6.0).bg(FIELD).hover(FIELD_HOVER);
            percent_field(ui, Prop::StopAt(x, i), s.at * 100.0, ground(54.0).pad_xy(8.0, 0.0));
            let color = s.color;
            ui.row("color", bx().fill().mid().round(6.0).bg(if at == Some(i) { FIELD_HOVER } else { FIELD }).clip(), |ui| {
                ui.stack("square", bx().size(26.0, 28.0).center(), |ui| {
                    ui.paint("p", bx().size(16.0, 16.0), move |p, r| swatch::swatch(p, r, 4.0, &Fill::solid(color)));
                })
                .on_click(msg(Msg::PickStop(i)));
                hex_field(ui, "hex", x, Some(i), &color.digits(), bx().fill())
            });
            percent_field(ui, Prop::StopAlpha(x, i), s.color.a * 100.0, ground(54.0).pad_xy(8.0, 0.0));
            if f.stops.len() > 2 {
                ui.row("minus", bx().size(14.0, 28.0).center(), |ui| {
                    ui.icon(Icon::Minus, 14.0, if ui.hot() { INK } else { INK_MUTED });
                })
                .tip(t("Remove"), "")
                .on_click(act(Act::DropStop(x, i)));
            }
        });
    }
}
/// The middle of the longest way between two stops.
fn widest(f: &Fill) -> f32 {
    f.stops.windows(2).max_by(|a, b| (a[1].at - a[0].at).total_cmp(&(b[1].at - b[0].at))).map_or(0.5, |w| (w[0].at + w[1].at) / 2.0)
}

fn color(ui: &mut U, c: Cards, x: Spot, f: &Fill) {
    let d = &c.k.design;
    let stop = stop_of(d, f);
    let now = color_of(f, stop);
    let hsv = hsv_of(d, now);
    let plain = now.opaque();
    let grip = ui.grip("shades");
    dragged(
        ui.paint("shades", bx().size(224.0, 140.0), move |p, r| {
            swatch::shades(p, r, hsv.h);
            swatch::knob(p, r.x + hsv.s * r.w, r.y + (1.0 - hsv.v) * r.h, plain, grip)
        }),
        x,
        Slide::Shade,
        0.0,
    );
    let slider = |ui: &mut U, name: &'static str, what: Slide, at: f32, knob: Rgba, squares: bool, paint: Box<dyn Fn(f32) -> Rgba>| {
        ui.row("name", bx().w(38.0).h(28.0).mid(), |ui| label(ui, name));
        let grip = ui.grip("bar");
        dragged(
            ui.paint("bar", bx().fill_w().h(28.0), move |p, r| {
                let b = Rect::new(r.x, r.y + 8.0, r.w, 12.0);
                swatch::bar(p, b, 6.0, squares, paint);
                swatch::knob(p, r.x + 8.0 + at * (r.w - 16.0), r.y + 14.0, knob, grip)
            }),
            x,
            what,
            8.0,
        )
    };
    let small_field = |ui: &mut U, value: String, part: Option<usize>, w: Option<f32>| {
        let set = move |e| msg(Msg::Part(x, part, e));
        let b = if let Some(w) = w { bx().w(w) } else { bx().fill_w() };
        ui.row(("part", part), b.h(28.0).mid().pad_xy(8.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            ui.field("v", &value, Field::new(txt(13.0)).select_all().at(bx().fill()))
                .on_commit(move |s| set(kalka_ui::Edit::Done(s)))
                .on_key(Key::Up, Mods::NONE, set(kalka_ui::Edit::Step(1.0)))
                .on_key(Key::Down, Mods::NONE, set(kalka_ui::Edit::Step(-1.0)));
        });
    };
    line(ui, "hue", |ui| {
        slider(ui, "Hue", Slide::Hue, hsv.h / 360.0, Rgba::from(Hsv { h: hsv.h, s: 1.0, v: 1.0 }), false, Box::new(|k| Rgba::from(Hsv { h: k * 360.0, s: 1.0, v: 1.0 })));
        small_field(ui, show(hsv.h, 0), None, Some(56.0))
    });
    line(ui, "alpha", |ui| {
        let (p, v) = match stop {
            Some(i) => (Prop::StopAlpha(x, i), now.a),
            None => (Prop::Alpha(x), f.opacity),
        };
        slider(ui, "Alpha", Slide::Alpha, v, plain, true, Box::new(move |k| plain.with_alpha(k)));
        percent_field(ui, p, v * 100.0, bx().w(56.0).pad_xy(8.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER))
    });
    line(ui, "format", |ui| {
        small(ui, Icon::Dropper, "Pick a color from the screen", false, msg(Msg::Dropper(Some((x, stop)))));
        ui.row("which", bx().w(72.0), |ui| {
            choice_in(ui, c, d.format.name(), Inner::Format, || Format::ALL.iter().map(|f| Item::new(f.name(), msg(Msg::Format(*f))).on(d.format == *f)).collect());
        });
        if d.format == Format::Hex {
            ui.row("hex", bx().fill_w().h(28.0).pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| hex_field(ui, "v", x, stop, &plain.digits(), bx().fill()));
        } else {
            for (i, v) in now.fields(d.format).into_iter().enumerate() {
                small_field(ui, v, Some(i), None)
            }
        }
    })
}

fn image(ui: &mut U, c: Cards, x: Spot, f: &Fill) {
    let video = f.kind == Kind::Video;
    reel::preview(ui, c);
    if video {
        reel::clip(ui, c, x, f)
    } else {
        reel::long_button(ui, "choose", Some(Icon::Image), if f.image.is_empty() { "Choose image" } else { "Replace image" }, msg(Msg::ChooseImage(x)))
    }
    choice_in(ui, c, t(f.scale.name()), Inner::Scale, || one_of(&Scale::ALL, Some(f.scale), Scale::name, |s| Act::Scale(x, s)));
    if f.scale == Scale::Crop && c.s.count == 1 && c.k.design.style().is_none() && !f.image.is_empty() {
        reel::long_button(ui, "crop", None, "Move and resize", msg(Msg::Crop(x)))
    }
    if video {
        return reel::playing(ui, c);
    }
    label(ui, "Adjustments");
    ui.col("adjust", bx().fill_w(), |ui| {
        for (i, (name, _)) in ADJUST.into_iter().enumerate() {
            ui.row(name, bx().fill_w().h(28.0).mid(), |ui| {
                ui.row("name", bx().w(80.0), |ui| label(ui, name));
                let v = f.adjust[i];
                let grip = ui.grip("bar");
                dragged(
                    ui.paint("bar", bx().w(104.0).h(28.0), move |p, r| {
                        let y = r.y + 14.0;
                        p.round(Rect::new(r.x, y - 2.0, r.w, 4.0), 2.0, FIELD_HOVER);
                        let mid = r.x + r.w / 2.0;
                        let at = r.x + 6.0 + (v + 1.0) / 2.0 * (r.w - 12.0);
                        p.fill(Rect::between((mid, y - 2.0), (at, y + 2.0)), ACCENT);
                        let half = 6.0 + 1.5 * grip;
                        p.round(Rect::new(at - half, y - half, half * 2.0, half * 2.0), half, kalka_ui::Ink::WHITE)
                    }),
                    x,
                    Slide::Adjust(i),
                    6.0,
                );
                ui.text(show(v * 100.0, 0), txt(13.0).right());
            });
        }
    });
}
