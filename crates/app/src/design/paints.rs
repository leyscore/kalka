// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Fills, strokes and effects: three lists of paints.
use super::bind;
use super::bits::*;
use super::own;
use super::write::{Act, List, Part, Prop, Spot};
use super::{Msg, Pop, look, picker, swatch};
use crate::parts::{style_button, style_line};
use crate::t;
use kalka_parts::styles::StyleUse;
use kalka_style::value::show;
use kalka_style::{Align, Cap, Effect, EffectKind, Fill, Join, Kind, Rgba, Stroke};
use kalka_ui::theme::*;
use kalka_ui::{Act as Hand, Bx, Cursor, Field, Float, Icon, Item, Key, Look, Mods, bx, txt};
use kalka_vector::Profile;

const NAMES: [(List, StyleUse, &str, &str); 3] = [(List::Fills, StyleUse::Fill, "Fill", "Add fill"), (List::Strokes, StyleUse::Stroke, "Stroke", "Add stroke"), (List::Effects, StyleUse::Effect, "Effects", "Add effect")];

/// The layers picked do not have the same.
pub fn mixed(ui: &mut U, list: List) {
    let words = match list {
        List::Fills | List::Behind => "Click + to replace mixed fills",
        List::Strokes => "Click + to replace mixed strokes",
        List::Effects => "Click + to replace mixed effects",
        List::Guides | List::Icon | List::Solid | List::Tints | List::State | List::Key => "Click + to replace mixed layout guides",
    };
    ui.text(t(words), txt(12.0).line(18.0).color(INK_MUTED).wrap());
}
/// The three lists: those with something in them first shown whole, then the others as names. `true`
/// when the last ones are names, under their line.
pub fn lists<'a>(ui: &mut U<'a>, c: Cards<'a>) -> bool {
    let mut lined = false;
    for (list, u, name, add) in NAMES {
        if list == List::Strokes && c.s.is_text() && c.s.len_of(List::Behind) != Some(0) {
            behind(ui, c)
        }
        if c.s.len_of(list) == Some(0) {
            if !lined {
                hair(ui, name);
                lined = true
            }
            empty_of(ui, c, part_of(list), name, |ui| buttons(ui, c, list, u, add))
        } else {
            lined = false;
            one(ui, c, list)
        }
    }
    lined
}
/// What a text that is a box as well has behind its words. A plain text has none, nor a name for it.
fn behind(ui: &mut U, c: Cards) {
    ui.col("behind", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, "Background", |ui| small(ui, Icon::Plus, "Add fill", false, act(Act::Add(List::Behind))));
        rows(ui, c, List::Behind)
    });
}
fn part_of(list: List) -> own::Part {
    match list {
        List::Strokes => own::Part::Stroke,
        List::Effects => own::Part::Effects,
        _ => own::Part::Fill,
    }
}
fn buttons<'a>(ui: &mut U<'a>, c: Cards<'a>, list: List, u: StyleUse, add: &'static str) {
    style_button(ui, c, u);
    small(ui, Icon::Plus, add, false, act(Act::Add(list)))
}
/// One of them, whole.
pub fn one<'a>(ui: &mut U<'a>, c: Cards<'a>, list: List) {
    let Some((_, u, name, add)) = NAMES.into_iter().find(|n| n.0 == list) else { return };
    ui.col(name, bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head_of(ui, c, part_of(list), name, |ui| buttons(ui, c, list, u, add));
        if style_line(ui, c, u) {
            if list == List::Strokes {
                stroke(ui, c)
            }
            return;
        }
        rows(ui, c, list);
        if list == List::Strokes && c.s.strokes.is_some() {
            stroke(ui, c)
        }
    });
}
fn rows(ui: &mut U, c: Cards, list: List) {
    let Some(n) = c.s.len_of(list) else {
        return mixed(ui, list);
    };
    if list == List::Fills && n > 0 {
        c.k.is_toured(crate::welcome::tour::Spot::Fill, ui.id_of(("one", c.k.design.rows.key(list, 0))))
    }
    for i in 0..n {
        ui.stack(("one", c.k.design.rows.key(list, i)), bx().fill_w().enter(COMES).settles(), |ui| {
            match list {
                List::Effects => effect(ui, c, i),
                _ => paint(ui, c, Spot::new(list, i)),
            }
            if n > 1 {
                handle(ui, c, list, i)
            }
        });
    }
}

/// A line from one edge of the panel to the other, over its margins of 14: 4 above it, 6 under.
/// It is known by what comes after it: a panel can have several.
pub(crate) fn hair(ui: &mut U, before: &'static str) {
    ui.stack(("line", before), bx().fill_w().h(11.0).settles(), |ui| {
        let end = bx().size(14.0, 1.0).bg(LINE);
        ui.rect("before", end.float(Float::At(-14.0, 4.0)));
        ui.rect("line", bx().fill_w().h(1.0).bg(LINE).float(Float::At(0.0, 4.0)));
        ui.row("after", bx().fill_w().h(1.0).justify(kalka_ui::Align::End).float(Float::At(14.0, 4.0)), |ui| {
            ui.rect("end", end);
        });
    });
}

/// From one paint of a list to the next.
pub const ROW: f32 = 34.0;
/// In the margin before a paint: what it is carried by. The line says where it would go.
fn handle(ui: &mut U, c: Cards, list: List, i: usize) {
    let carried = c.k.design.carried.filter(|h| c.here() && h.0 == list);
    ui.row("handle", bx().size(13.0, 28.0).center().float(Float::At(-14.0, 0.0)), |ui| {
        if ui.hot() || carried.is_some_and(|h| h.1 == i) {
            dots(ui)
        }
    })
    .cursor(Cursor::Grab)
    .on_drag(move |p| Some(msg(Msg::Carry(list, i, p.dy, p.act == Hand::Up))));
    if let Some((_, from, to)) = carried
        && to == i
        && from != to
    {
        ui.rect("there", bx().fill_w().h(2.0).round(1.0).bg(ACCENT).float(Float::At(0.0, if to > from { 30.0 } else { -4.0 })));
    }
}

/// What says that a line can be carried.
pub fn dots(ui: &mut U) {
    for x in 0..2 {
        ui.col(("dots", x), bx().pad(1.0).gap(2.0), |ui| {
            for y in 0..3 {
                ui.rect(y, bx().size(2.0, 2.0).round(1.0).bg(INK_FAINT));
            }
        });
    }
}

/// What typing a colour and an opacity does, wherever they are shown.
pub fn hex_field(ui: &mut U, key: &str, x: Spot, stop: Option<usize>, shown: &str, b: Bx) {
    ui.field(key, shown, Field::new(txt(13.0)).select_all().at(b)).on_commit(move |s| msg(Msg::Color(x, stop, s)));
}
pub fn percent_field(ui: &mut U, p: Prop, v: f32, b: Bx) {
    let set = move |e| msg(Msg::Set(p, e));
    ui.row(("of", p), b.h(28.0).mid(), |ui| {
        ui.field("v", &show(v, 0), Field::new(txt(13.0)).select_all().at(bx().fill()))
            .on_commit(move |s| set(kalka_ui::Edit::Done(s)))
            .on_key(Key::Up, Mods::NONE, set(kalka_ui::Edit::Step(1.0)))
            .on_key(Key::Down, Mods::NONE, set(kalka_ui::Edit::Step(-1.0)))
            .on_key(Key::Up, Mods::SHIFT, set(kalka_ui::Edit::Step(10.0)))
            .on_key(Key::Down, Mods::SHIFT, set(kalka_ui::Edit::Step(-10.0)));
        ui.text("%", txt(13.0).color(INK_FAINT));
    });
}
/// The square of a paint, that opens the picker.
pub fn square(ui: &mut U, c: Cards, x: Spot, f: &Fill, side: f32) {
    let (kind, mut f) = (f.kind, f.clone());
    if kind == Kind::Solid {
        // It goes to the colour picked; under a pointer that chooses, it is that colour.
        let was = ui.at_once(true);
        ui.at_once(was || c.k.design.pictures.held);
        let mut turn = |key: &'static str, v: f32| ui.ease(("ink", x, key), v, 0.16);
        f.color = Rgba { r: turn("r", f.color.r), g: turn("g", f.color.g), b: turn("b", f.color.b), a: turn("a", f.color.a) };
        ui.at_once(was);
    }
    ui.stack("square", bx().size(side + 10.0, 28.0).center(), |ui| {
        ui.paint("paint", bx().size(side, side), move |p, r| swatch::swatch(p, r, 4.0, &f));
        if kind.is_media() {
            ui.icon(if kind == Kind::Video { Icon::Video } else { Icon::Image }, 12.0, INK_MUTED);
        }
    })
    .on_click(open(c, Pop::Paint(x)));
}
pub fn eye_and_minus(ui: &mut U, list: List, i: usize, shown: bool) {
    ends(ui, 2, |ui| {
        small(ui, if shown { Icon::Eye } else { Icon::EyeOff }, if shown { "Hide" } else { "Show" }, false, act(Act::Show(list, i)));
        small(ui, Icon::Minus, "Remove", false, act(Act::Remove(list, i)))
    })
}

fn paint(ui: &mut U, c: Cards, x: Spot) {
    let Some(f) = c.s.paint(x) else { return };
    ui.row(("paint", x), bx().fill_w().h(28.0).mid().gap(6.0), |ui| {
        if c.is_open(Pop::Paint(x)) {
            picker::view(ui, c, x, &f)
        }
        plate(ui, c, x, &f);
        eye_and_minus(ui, x.list, x.at, f.shown)
    });
}

/// The square of a paint, its colour and its opacity.
pub fn plate(ui: &mut U, c: Cards, x: Spot, f: &Fill) {
    ui.row("box", bx().fill().mid().round(6.0).bg(FIELD).hover(FIELD_HOVER).clip(), |ui| {
        square(ui, c, x, f, 16.0);
        if f.kind == Kind::Solid {
            bind::hex(ui, c, x, f)
        } else {
            ui.row("kind", bx().fill().mid(), |ui| {
                ui.text(t(picker::kind_name(f.kind)), txt(13.0));
            })
            .on_click(open(c, Pop::Paint(x)));
        }
        ui.rect("line", bx().size(1.0, 16.0).bg(INK_FAINT.fade(0.4)));
        percent_field(ui, Prop::Alpha(x), f.opacity * 100.0, bx().w(80.0).pads(7.0, 0.0, 28.0, 0.0))
    });
}

/// What all the strokes of a layer share.
fn stroke(ui: &mut U, c: Cards) {
    let Some(one) = c.s.strokes.as_ref().and_then(|s| s.list.last()) else { return };
    let drawing = c.s.drawing == Some(true);
    let sides = c.s.strokes.as_ref().is_some_and(|s| s.sides.is_some());
    if c.s.lettered == Some(true) {
        // Around letters, a line is plain and over their edge.
        return line(ui, "width", |ui| number(ui, c, Prop::Weight, letter("W")));
    }
    line(ui, "width", |ui| {
        // Side by side, a stroke is a border: always inside. An open line has no inside.
        if !sides && c.s.sided == Some(true) {
            choice(ui, c, t(one.align.name()), Pop::StrokeAlign, || one_of(Align::ALL, Some(one.align), Align::name, Act::StrokeAlign));
        }
        ui.row("w", bx().w(76.0), |ui| number(ui, c, Prop::Weight, letter("W")));
        ends(ui, 2, |ui| {
            small(ui, Icon::Sliders, "Stroke settings", c.is_open(Pop::StrokeSettings), open(c, Pop::StrokeSettings));
            if !drawing {
                mode(ui, Icon::Cells, "Stroke per side", sides, act(Act::Sides(!sides)))
            }
        });
        if c.is_open(Pop::StrokeSettings) {
            ui.popover("settings", Float::BesideLeft(18.0), bx().w(288.0), CLOSE, |ui| settings(ui, c));
        }
    });
    if sides {
        for (key, two) in [("sides", [(0, Icon::PadTop), (1, Icon::PadRight)]), ("sides 2", [(2, Icon::PadBottom), (3, Icon::PadLeft)])] {
            line(ui, key, |ui| {
                for (i, icon) in two {
                    number(ui, c, Prop::SideWeight(i), with(icon))
                }
            })
        }
    }
}
fn settings(ui: &mut U, c: Cards) {
    let Some(one) = c.s.strokes.as_ref().and_then(|s| s.list.last()) else { return };
    popover_title(ui, "Stroke settings");
    ui.col("in", bx().fill_w().gap(10.0).pad_xy(14.0, 12.0), |ui| {
        let swells = c.s.swells == Some(true);
        if swells {
            super::swell::view(ui, c)
        }
        // A brush has ends and corners of its own, and a stroke that swells is in one piece.
        if swells && c.s.brush != Some(None) {
            return;
        }
        let dashed = !one.dash.is_empty();
        if swells && c.s.profile != Some(Some(Profile::Uniform)) {
            return caps(ui, c, one);
        }
        switch(ui, "Dashed stroke", dashed, act(Act::Dashed));
        // The line of a box is that of CSS, which draws its dashes and its corners its own way.
        if c.s.drawing != Some(true) {
            if dashed {
                switch(ui, "Dotted", one.is_dotted(), act(Act::Dotted))
            }
            return;
        }
        if dashed {
            line(ui, "dash", |ui| {
                for (i, name) in ["Dash", "Gap"].into_iter().enumerate() {
                    under(ui, name, |ui| number(ui, c, Prop::Dash(i), Look::default()))
                }
            })
        }
        caps(ui, c, one)
    });
}
fn caps(ui: &mut U, c: Cards, one: &Stroke) {
    across(ui, "Stroke cap", |ui| {
        ui.segments("caps", |ui| {
            // A head goes at the end of a line.
            let line = c.k.now().edit.is_line();
            let all = Cap::ALL.iter().zip([Icon::Minus, Icon::Circle, Icon::Square, Icon::Chevron, Icon::Triangle]);
            for (k, icon) in all.filter(|(k, _)| line || !matches!(k, Cap::Arrow | Cap::Triangle)) {
                ui.icon_segment(k.name(), icon, one.cap == *k, act(Act::Cap(*k))).tip(t(k.name()), "");
            }
        });
    });
    across(ui, "Stroke join", |ui| {
        ui.segments("joins", |ui| {
            for (k, icon) in Join::ALL.iter().zip([Icon::Corner, Icon::Triangle, Icon::Circle]) {
                ui.icon_segment(k.name(), icon, one.join == *k, act(Act::Join(*k))).tip(t(k.name()), "");
            }
        });
    });
    if one.join == Join::Miter {
        across(ui, "Miter limit", |ui| number(ui, c, Prop::Miter, with(Icon::Miter)))
    }
}
/// Words and a switch, over the whole width.
pub fn switch(ui: &mut U, words: &'static str, on: bool, m: crate::Msg) {
    ui.row(words, bx().fill_w().h(24.0).mid(), |ui| {
        ui.text(t(words), txt(13.0).fill());
        ui.toggle("on", on, m);
    });
}

fn effect(ui: &mut U, c: Cards, i: usize) {
    let Some(e) = c.s.effects.as_ref().and_then(|l| l.get(i)) else { return };
    let is_open = c.here() && c.k.design.effect == Some(i);
    ui.col(("effect", i), bx().fill_w().gap(6.0), |ui| {
        line(ui, "row", |ui| {
            let f = Fill { opacity: if e.kind.is_blur() { 0.0 } else { e.color.a }, ..Fill::solid(e.color) };
            ui.stack("open", bx().size(22.0, 28.0).center(), |ui| {
                ui.paint("paint", bx().size(20.0, 20.0), move |p, r| swatch::swatch(p, r, 4.0, &f));
            })
            .tip(t(if is_open { "Close the settings" } else { "Settings" }), "")
            .on_click(msg(Msg::OpenEffect(i)));
            choice(ui, c, t(e.kind.name()), Pop::EffectKind(i), || one_of(EffectKind::ALL, Some(e.kind), EffectKind::name, |k| Act::EffectKind(i, k)));
            eye_and_minus(ui, List::Effects, i, e.shown)
        });
        if is_open {
            opened(ui, |ui| details(ui, c, i, e))
        }
    });
}
fn details(ui: &mut U, c: Cards, i: usize, e: &Effect) {
    let pair = |ui: &mut U, key: &'static str, two: [(Part, Look); 2]| {
        line(ui, key, |ui| {
            for (p, look) in two {
                number(ui, c, Prop::Effect(i, p), look)
            }
        })
    };
    let both = |ui: &mut U, key: &'static str, two: [(Part, &'static str, &'static str); 2]| {
        line(ui, key, |ui| {
            for (p, name, unit) in two {
                under(ui, name, |ui| number(ui, c, Prop::Effect(i, p), Look { unit, ..Look::default() }))
            }
        })
    };
    let words = |ui: &mut U, name: &'static str, pop: Pop, all: &'static [(&'static str, &'static str)], key: &'static str| {
        let now = all.iter().find(|w| w.0 == e.word(key)).unwrap_or(&all[0]);
        named(ui, name, |ui| choice(ui, c, t(now.1), pop, || all.iter().map(|w| Item::new(t(w.1), act(Act::EffectWord(i, key, w.0))).on(w.0 == now.0)).collect()))
    };
    if e.kind.is_shadow() {
        named(ui, "Blend mode", |ui| choice(ui, c, t(e.blend.name()), Pop::EffectBlend(i), || look::blends(Some(e.blend), false, |b| Act::EffectBlend(i, b))));
        pair(ui, "xy", [(Part::X, letter("X")), (Part::Y, letter("Y"))]);
        pair(ui, "bs", [(Part::Radius, letter("B")), (Part::Spread, letter("S"))])
    } else if e.kind.is_blur() {
        let on = e.is_progressive();
        named(ui, "Blur type", |ui| choice(ui, c, t(if on { "Progressive" } else { "Uniform" }), Pop::EffectWord(i), || one_of(&[false, true], Some(on), |p| if p { "Progressive" } else { "Uniform" }, |p| Act::Progressive(i, p))));
        if on {
            const SIDES: [&str; 4] = ["To the top", "To the right", "To the bottom", "To the left"];
            named(ui, "Direction", |ui| choice(ui, c, t(SIDES[e.side()]), Pop::EffectSide(i), || one_of(&[0, 1, 2, 3], Some(e.side()), |s| SIDES[s], |s| Act::Side(i, s))));
            pair(ui, "ab", [(Part::Start, letter("A")), (Part::Radius, letter("B"))])
        } else {
            number(ui, c, Prop::Effect(i, Part::Radius), letter("B"))
        }
    }
    match e.kind {
        EffectKind::Noise => {
            words(ui, "Noise type", Pop::EffectWord(i), &[("MONOTONE", "Monotone"), ("DUOTONE", "Duotone"), ("MULTITONE", "Multitone")], "noiseType");
            both(ui, "grain", [(Part::Grain, "Size", ""), (Part::Density, "Density", "%")]);
            if e.word("noiseType") == "MULTITONE" {
                beside(ui, "Opacity", |ui| number(ui, c, Prop::Effect(i, Part::Tone), Look { unit: "%", ..Look::default() }))
            }
        }
        EffectKind::Texture => {
            both(ui, "grain", [(Part::Grain, "Size", ""), (Part::Radius, "Radius", "")]);
            let on = e.more.get("clipToShape").is_none_or(|v| v != false);
            ui.check("clip", t("Clip to shape"), on, act(Act::ClipTexture(i)));
        }
        EffectKind::Glass => {
            both(ui, "light", [(Part::Light, "Light", "%"), (Part::LightAngle, "Light angle", "°")]);
            both(ui, "refraction", [(Part::Refraction, "Refraction", "%"), (Part::Depth, "Depth", "")]);
            both(ui, "dispersion", [(Part::Dispersion, "Dispersion", "%"), (Part::Radius, "Frost", "")])
        }
        _ => {}
    }
    if e.kind.is_shadow() || e.kind == EffectKind::Noise && e.word("noiseType") != "MULTITONE" {
        color(ui, c, Spot::new(List::Effects, i))
    }
    if e.kind == EffectKind::Noise && e.word("noiseType") == "DUOTONE" {
        named(ui, "Second color", |ui| color(ui, c, Spot { second: true, ..Spot::new(List::Effects, i) }))
    }
}
/// A colour of an effect.
pub fn color(ui: &mut U, c: Cards, x: Spot) {
    let Some(f) = c.s.paint(x) else { return };
    ui.row(("color", x), bx().fill_w().h(28.0).mid().round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        if c.is_open(Pop::Paint(x)) {
            picker::view(ui, c, x, &f)
        }
        square(ui, c, x, &f, 16.0);
        bind::hex(ui, c, x, &f);
        ui.rect("line", bx().size(1.0, 16.0).bg(INK_FAINT.fade(0.4)));
        percent_field(ui, Prop::Alpha(x), f.opacity * 100.0, bx().w(80.0).pads(7.0, 0.0, 28.0, 0.0))
    });
}

/// What is behind the artboards.
pub fn page(ui: &mut U, c: Cards) {
    let x = Spot::new(List::Fills, 0);
    let Some(mut f) = c.s.paint(x) else { return };
    // Nobody chose: the one of the app, as it shows.
    let e = &c.k.now().edit;
    // Nor the one of the file while the canvas does not take it.
    if super::seen::page_ink(&e.doc, e.body()).is_none() || !c.k.own.prefs.page_background {
        f = Fill::solid(kalka_style::Rgba::of(CANVAS.of(ui.is_light()).0))
    }
    ui.stack("ground", bx().fill_w().h(28.0), |ui| {
        if c.is_open(Pop::Paint(x)) {
            picker::view(ui, c, x, &f)
        }
        plate(ui, c, x, &f)
    });
}
