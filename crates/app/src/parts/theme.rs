// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Makes a theme from named colours, beside the page of the variables, which shows what it gives. A theme is a mode of a collection that holds
//! colours; the first one of a document comes with its dark one.
use crate::bell::Tone;
use super::Pick;
use super::bits::*;
use super::tint::{self, Slide, Tint};
use crate::design::swatch;
use crate::settings::bricks;
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::Doc;
use kalka_parts::variables::{Collection, VariableKind, Variables};
use kalka_style::{Fill, Rgba};
use kalka_ui::theme::*;
use kalka_ui::{Field, Float, Icon, Item, Key, Mods, bx, txt};

#[derive(Clone, Debug)]
pub enum Msg {
    Name(String),
    /// The colours go to another collection, by its place.
    Into(usize),
    Called(usize, String),
    Hex(usize, String),
    /// Opens the picker of a colour, or closes it.
    Tint(Option<usize>),
    Slide(usize, Slide, (f32, f32)),
    /// The colours one began with.
    Again,
    Darken,
    Add,
    Remove(usize),
    Make,
    Close,
}
fn say_it(m: Msg) -> crate::Msg {
    msg(super::Msg::NewTheme(m))
}

struct Named {
    /// The variable it is for. Empty in the first theme, which makes them.
    id: String,
    name: String,
    color: Rgba,
}
#[derive(Default)]
pub struct State {
    /// The document it is for; 0 while none is made.
    of: u64,
    /// The collections that hold colours, and which one the theme is for. None: this is the first theme.
    all: Vec<(String, String)>,
    into: Option<usize>,
    name: String,
    colors: Vec<Named>,
    tinting: Option<usize>,
    tint: Tint,
}

/// What most interfaces need. These name variables, which are read in code: they are not translated.
const FIRST: [(&str, &str); 7] =
    [("Background", "#ffffff"), ("Surface", "#f4f4f5"), ("Text", "#18181b"), ("Muted text", "#71717a"), ("Primary", "#2f5bea"), ("Accent", "#f97316"), ("Border", "#e4e4e7")];

/// The same colour in a dark theme. A grey is as far from the dark ground as it was from the light one; a
/// colour stays itself, lighter when a dark ground would hide it.
fn darkened(c: Rgba) -> Rgba {
    let [l, a, b] = c.lab();
    let l = if a.hypot(b) >= 0.06 { l.max(0.6) } else { (1.15 - l).min(0.97) };
    Rgba::from_lab([l, a, b]).with_alpha(c.a)
}

fn has_colors(c: &Collection) -> bool {
    c.variables.iter().any(|v| v.kind == VariableKind::Color)
}

impl State {
    fn start(&mut self, d: &Doc) {
        let Some((id, _)) = self.into.and_then(|i| self.all.get(i)) else {
            self.colors = FIRST.into_iter().map(|(n, c)| Named { id: String::new(), name: n.into(), color: Rgba::parse(c).unwrap_or(Rgba::BLACK) }).collect();
            return;
        };
        let v = Variables::of(d);
        let shown = v.shown();
        let Some(c) = v.collections.iter().find(|c| c.id == *id) else { return };
        let worth = |css: &str| Rgba::parse(kalka_parts::variables::resolve(css, &shown).trim());
        self.colors = c.variables.iter().filter(|x| x.kind == VariableKind::Color).filter_map(|x| Some(Named { id: x.id.clone(), name: x.name.clone(), color: worth(c.value(x, c.shown))? })).collect()
    }
    fn can(&self) -> bool {
        !self.name.trim().is_empty() && !self.colors.is_empty() && self.colors.iter().all(|c| !c.name.trim().is_empty())
    }
}

/// Begins one with what the document has, on the page of the variables.
pub(super) fn open_new(k: &mut Kalka) {
    let d = &k.tabs[k.tab].edit.doc;
    let v = Variables::of(d);
    let mut s = State::default();
    s.all = v.collections.iter().filter(|c| has_colors(c)).map(|c| (c.id.clone(), c.name.clone())).collect();
    s.into = (!s.all.is_empty()).then_some(0);
    s.name = match v.collections.iter().find(|c| has_colors(c)) {
        Some(c) => c.free_mode_name(&format!("Theme {}", c.modes.len() + 1)),
        None => "Light".into(),
    };
    s.start(d);
    s.of = k.tabs[k.tab].care.id;
    if let Some((id, _)) = s.into.and_then(|i| s.all.get(i)) {
        k.parts.vars.show(id)
    }
    k.parts.theme = s;
    k.panel = Some(crate::rail::Panel::Variables)
}

pub fn update(k: &mut Kalka, m: Msg) {
    let d = &k.tabs[k.tab].edit.doc;
    let s = &mut k.parts.theme;
    match m {
        Msg::Name(n) => s.name = n,
        Msg::Into(i) => {
            s.into = Some(i);
            s.start(d);
            if let Some((id, _)) = s.all.get(i) {
                k.parts.vars.show(id)
            }
            k.pop = None
        }
        Msg::Called(i, n) => s.colors.get_mut(i).into_iter().for_each(|c| c.name = n.clone()),
        Msg::Hex(i, words) => {
            let words = words.trim();
            let c = Rgba::parse(words).or_else(|| Rgba::parse(&format!("#{words}")));
            if let (Some(c), Some(to)) = (c, s.colors.get_mut(i)) {
                to.color = c
            }
        }
        Msg::Tint(i) => (s.tinting, s.tint) = (i, Tint::default()),
        Msg::Slide(i, what, at) => {
            if let Some(c) = s.colors.get_mut(i) {
                c.color = s.tint.slide(c.color, what, at)
            }
        }
        Msg::Again => s.start(d),
        Msg::Darken => s.colors.iter_mut().for_each(|c| c.color = darkened(c.color)),
        Msg::Add => s.colors.push(Named { id: String::new(), name: String::new(), color: Rgba::parse("#888888").unwrap_or(Rgba::BLACK) }),
        Msg::Remove(i) => {
            if i < s.colors.len() {
                s.colors.remove(i);
                s.tinting = None
            }
        }
        Msg::Make => make(k),
        Msg::Close => s.of = 0,
    }
}

fn make(k: &mut Kalka) {
    let s = &k.parts.theme;
    if !s.can() {
        return;
    }
    let d = &mut k.tabs[k.tab].edit.doc;
    let mut v = Variables::of(d);
    let name = s.name.trim();
    let made = match s.into.and_then(|i| s.all.get(i)) {
        Some((id, _)) => {
            let Some(c) = v.collections.iter().position(|c| c.id == *id) else { return };
            let from = v.collections[c].default_mode;
            let mode = v.add_mode(d, c, name, from);
            for x in &s.colors {
                v.set(&x.id, mode, &x.color.css());
            }
            (c, mode)
        }
        None => {
            let c = v.add_collection(d, "Theme");
            v.collections[c].modes[0].name = name.into();
            let dark = v.add_mode(d, c, "Dark", 0);
            for x in &s.colors {
                let id = v.add(d, c, x.name.trim(), VariableKind::Color, &x.color.css());
                v.set(&id, dark, &darkened(x.color).css());
            }
            (c, 0)
        }
    };
    let name = v.collections[made.0].modes[made.1].name.clone();
    if v.save(d, "Create theme") {
        // Shown at once.
        v.show_mode(d, made.0, made.1);
        k.parts.vars.show(&v.collections[made.0].id);
        k.say_so(Tone::Done, say("The theme “{0}” is made", &[&name]))
    } else {
        k.say_so(Tone::Wrong, t("The file of the variables cannot be read: nothing is written over it.").into())
    }
    k.parts.theme.of = 0
}

// ---- beside the page of the variables

/// The theme being made is of this document.
pub(super) fn is_on(k: &Kalka) -> bool {
    k.parts.theme.of == k.now().care.id
}

pub(super) fn beside<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let s = &k.parts.theme;
    let first = s.into.is_none();
    let foot = |ui: &mut U<'a>| {
        ui.push();
        ui.text_button("no", t("Cancel"), false, say_it(Msg::Close));
        button(ui, "yes", t("Create"), s.can(), say_it(Msg::Make))
    };
    bricks::side_and(ui, t("Create theme"), say_it(Msg::Close), foot, |ui| {
        note(ui, t(if first { "Name the colors of your interface. Kalka also makes a dark theme from them." } else { "Pick a color for each name. The theme is shown at once." }));
        ui.col("form", bx().fill_w().gap(8.0), |ui| {
            named(ui, "name", t("Name"), |ui| {
                field(ui, |ui, b| {
                    ui.field("v", &s.name, Field::new(txt(13.0)).auto().select_all().at(b)).on_text(|n| say_it(Msg::Name(n))).on_key(Key::Enter, Mods::NONE, say_it(Msg::Make));
                })
            });
            if s.all.len() > 1 {
                named(ui, "into", t("Collection"), |ui| {
                    let shown = s.into.and_then(|i| s.all.get(i)).map_or("", |c| &c.1);
                    choice(ui, k, Pick::ThemeInto, shown, || s.all.iter().enumerate().map(|(i, c)| Item::new(c.1.clone(), say_it(Msg::Into(i))).on(s.into == Some(i))).collect())
                })
            }
        });
        ui.col("colors", bx().fill_w().gap(6.0), |ui| {
            ui.row("head", bx().fill_w().h(30.0).mid().gap(6.0), |ui| {
                ui.text(t("Colors"), kalka_ui::title().fill());
                ui.text_button("again", t("Start over"), false, say_it(Msg::Again));
                ui.text_button("dark", t("Make it dark"), false, say_it(Msg::Darken));
            });
            ui.space(2.0);
            for (i, c) in s.colors.iter().enumerate() {
                color(ui, s, i, c)
            }
            if first {
                ui.row("add", bx().fill_w().pads(0.0, 4.0, 0.0, 0.0), |ui| {
                    ui.text_button("more", t("Add color"), false, say_it(Msg::Add));
                });
            }
        });
    })
}

/// What the theme gives, in the place of the table: its colours by those of the mode shown now, or by those of
/// the dark theme that comes with the first one.
pub(super) fn result(k: &Kalka, ui: &mut U) {
    let s = &k.parts.theme;
    let v = Variables::of(&k.now().edit.doc);
    let there = s.into.and_then(|i| s.all.get(i)).and_then(|(id, _)| v.collections.iter().find(|c| c.id == *id));
    let shown = v.shown();
    let now = |c: &Named| there.and_then(|t| Some(Rgba::parse(kalka_parts::variables::resolve(t.value(t.variables.iter().find(|x| x.id == c.id)?, t.shown), &shown).trim())));
    let mine = if s.name.trim().is_empty() { "…" } else { s.name.trim() };
    ui.row("top", bx().fill_w().h(72.0).align(kalka_ui::Align::End).pads(24.0, 0.0, 24.0, 0.0), |ui| {
        ui.text(there.map_or("Theme", |c| &c.name).to_string(), txt(24.0).face(kalka_ui::Face::Display).line(30.0).fill());
    });
    let half = |ui: &mut U, key: &'static str, body: &mut dyn FnMut(&mut U)| {
        ui.row(key, bx().fill_w().h(28.0).mid().gap(10.0), |ui| body(ui));
    };
    ui.row("modes", bx().fill_w().h(52.0).mid().pads(40.0, 0.0, 24.0, 0.0), |ui| {
        half(ui, "name", &mut |ui| {
            ui.text(t("Name"), txt(12.0).color(INK_MUTED).fill());
        });
        let (a, b) = match there {
            Some(c) => (c.modes.get(c.shown).map_or("", |m| &m.name), mine),
            None => (mine, "Dark"),
        };
        for (key, name) in [("a", a), ("b", b)] {
            half(ui, key, &mut |ui| {
                ui.text(name.to_string(), txt(13.0).semibold().fill());
            })
        }
    });
    let n = s.colors.len();
    ui.list("result", bx().fill().pads(24.0, 0.0, 24.0, 16.0), n, 49.0, None, |ui, i| {
        let c = &s.colors[i];
        let r = |on: bool| if on { 10.0 } else { 0.0 };
        let (a, b) = if there.is_some() { (now(c).flatten(), Some(c.color)) } else { (Some(c.color), Some(darkened(c.color))) };
        ui.row(("one", i), bx().fill_w().h(48.0).mid().pads(16.0, 0.0, 0.0, 0.0).rounds([r(i == 0), r(i == 0), r(i + 1 == n), r(i + 1 == n)]).bg(FIELD), |ui| {
            half(ui, "name", &mut |ui| {
                ui.text(c.name.clone(), txt(13.0).fill());
            });
            for (key, c) in [("a", a), ("b", b)] {
                half(ui, key, &mut |ui| {
                    let Some(c) = c else { return };
                    let f = Fill { opacity: c.a, ..Fill::solid(c.opaque()) };
                    ui.paint("paint", bx().size(20.0, 20.0), move |p, r| swatch::swatch(p, r, 5.0, &f));
                    ui.text(c.digits(), txt(13.0).color(INK_MUTED).fill());
                })
            }
        });
    });
}
fn field<'a>(ui: &mut U<'a>, body: impl FnOnce(&mut U<'a>, kalka_ui::Bx)) {
    ui.row("box", bx().fill_w().h(28.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| body(ui, bx().fill()));
}
fn color(ui: &mut U, s: &State, i: usize, c: &Named) {
    ui.row(("color", i), bx().fill_w().h(28.0).mid().gap(8.0), |ui| {
        ui.row("called", bx().fill_w().h(28.0).mid(), |ui| {
            if c.id.is_empty() {
                field(ui, |ui, b| {
                    ui.field("name", &c.name, Field::new(txt(13.0)).hint(t("Color name")).at(b)).on_text(move |n| say_it(Msg::Called(i, n)));
                })
            } else {
                ui.text(c.name.clone(), txt(13.0).fill());
            }
        });
        ui.stack("value", bx().w(136.0).h(28.0), |ui| {
            ui.row("box", bx().fill().mid().round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                let f = Fill { opacity: c.color.a, ..Fill::solid(c.color.opaque()) };
                ui.stack("square", bx().size(28.0, 28.0).center(), |ui| {
                    ui.paint("paint", bx().size(16.0, 16.0), move |p, r| swatch::swatch(p, r, 4.0, &f));
                })
                .on_click(say_it(Msg::Tint((s.tinting != Some(i)).then_some(i))));
                ui.field("hex", &c.color.digits(), Field::new(txt(13.0)).select_all().at(bx().fill())).on_commit(move |w| say_it(Msg::Hex(i, w)));
            });
            if s.tinting == Some(i) {
                ui.popover("tint", Float::Beside(36.0), bx().w(240.0).pad(12.0).gap(8.0), say_it(Msg::Tint(None)), |ui| {
                    tint::view(ui, s.tint, c.color, move |what, at, _| say_it(Msg::Slide(i, what, at)));
                });
            }
        });
        if c.id.is_empty() {
            small(ui, Icon::Minus, "Remove", say_it(Msg::Remove(i)))
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_dark_colour_is_the_one_the_official_app_makes() {
        let of = |c: &str| format!("#{}", darkened(Rgba::parse(c).unwrap()).digits()).to_lowercase();
        assert_eq!([of("#4f46e5"), of("#eef2ff"), of("#172554")], ["#6565ff", "#11131c", "#6a7eb5"]);
        assert!((darkened(Rgba::parse("#53648780").unwrap()).a - 0.5).abs() < 0.01)
    }
}
