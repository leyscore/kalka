// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Values that are a variable: the diamond at the end of a field, the name of the variable in place of
//! the value, and the list that gives one, takes it away or makes a new one. `var(--name)` in what the
//! layer says is all there is to it.
use super::bits::*;
use super::seen::Seen;
use super::write::{Give, List, Part, Pen, Prop, Spot};
use super::{Pop, swatch};
use crate::words::say;
use crate::{Kalka, shell, t};
use kalka_doc::{Doc, Id};
use kalka_parts::variables::{Variable, VariableKind, Variables, number_of};
use kalka_style::effect::EffectKind;
use kalka_style::{Fill, Kind, Measure, Rgba, Said, Sizing, flow, letters, props, value};
use kalka_ui::theme::*;
use kalka_ui::{Field, Float, Icon, Ink, Key, Look, Mods, bx, txt};

/// The numbers a variable can be, by the property of each: sizes, least and most, paddings, gaps,
/// corners, then the rest.
pub const CSS: [&str; BOUND] = [
    "width",
    "height",
    "min-width",
    "max-width",
    "min-height",
    "max-height",
    flow::PADDING[0],
    flow::PADDING[1],
    flow::PADDING[2],
    flow::PADDING[3],
    "column-gap",
    "row-gap",
    flow::CORNERS[0],
    flow::CORNERS[1],
    flow::CORNERS[2],
    flow::CORNERS[3],
    "opacity",
    "line-height",
    "font-size",
    "letter-spacing",
];
pub const BOUND: usize = 20;
/// Each of them, for the slices of one.
const EACH: [usize; BOUND] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
/// What parts of a text can have of their own.
pub fn is_worn(i: usize) -> bool {
    i >= 18
}

pub type Bound = [Option<Option<String>>; BOUND];
/// What the numbers of a layer are.
pub fn read(s: Said, id: Id) -> Bound {
    let mut all: [Option<&str>; BOUND] = CSS.map(|_| None);
    for i in (0..6).chain(16..BOUND) {
        all[i] = s.follows(id, CSS[i])
    }
    all[6..10].copy_from_slice(&flow::padding_follows(s, id));
    all[10..12].copy_from_slice(&flow::gaps_follow(s, id));
    all[12..16].copy_from_slice(&flow::corners_follow(s, id));
    all.map(|f| Some(f.map(String::from)))
}
/// The same for a part of a text.
pub fn read_worn(s: Said, part: Id, whole: Id) -> Bound {
    let of = |i: usize| {
        let above = s.doc.up(part).take_while(|u| *u != whole).chain([whole]);
        let said = above.map(|u| s.raw(u, CSS[i])).find(|v| !v.is_empty())?;
        value::variable(said).map(String::from)
    };
    std::array::from_fn(|i| is_worn(i).then(|| of(i)))
}

/// A field that a variable can fill.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Slot {
    Number(Prop),
    Color(Spot),
}
#[derive(Clone, Debug, PartialEq, Default)]
pub enum Follows {
    #[default]
    Nothing,
    /// The layers do not agree.
    Mixed,
    One(String),
}
impl Slot {
    /// Which of [`CSS`] a number is.
    fn places(self) -> &'static [usize] {
        let Slot::Number(p) = self else { return &[] };
        let one = |i: usize| &EACH[i..=i];
        match p {
            Prop::W => one(0),
            Prop::H => one(1),
            Prop::Limit(i) => one(2 + i),
            Prop::Pad(i) => one(6 + i),
            Prop::PadAcross => &[7, 9],
            Prop::PadDown => &[6, 8],
            Prop::Gap(i) => one(10 + i),
            Prop::Radius => &EACH[12..16],
            Prop::Corner(i) => one(12 + i),
            Prop::Opacity => one(16),
            Prop::LineHeight => one(17),
            Prop::FontSize => one(18),
            Prop::Spacing => one(19),
            _ => &[],
        }
    }
    /// Which number of a shadow or a blur it is, and of which one.
    fn of_effect(self) -> Option<(usize, usize)> {
        let Slot::Number(Prop::Effect(i, p)) = self else { return None };
        [Part::X, Part::Y, Part::Radius, Part::Spread].iter().position(|o| *o == p).map(|k| (i, k))
    }
    pub fn follows(self, s: &Seen) -> Follows {
        let one = |f: &Option<String>| f.clone().map_or(Follows::Nothing, Follows::One);
        if let Slot::Color(x) = self {
            return s.paint(x).map_or(Follows::Nothing, |f| one(&f.follows));
        }
        if let Some((i, k)) = self.of_effect() {
            return s.effects.as_ref().and_then(|e| e.get(i)).map_or(Follows::Nothing, |e| one(&e.follows[k]));
        }
        let mut all = self.places().iter().map(|i| &s.bound[*i]);
        match all.next() {
            None => Follows::Nothing,
            Some(Some(f)) if all.all(|o| o.as_ref() == Some(f)) => one(f),
            _ => Follows::Mixed,
        }
    }
    /// Whether these layers can have a variable there.
    fn fits(self, s: &Seen) -> bool {
        // An effect that CSS has no word for is kept with all the others as numbers.
        let plain = s.drawing == Some(false) && s.effects.as_ref().is_some_and(|l| !l.iter().any(|e| e.is_beyond_css(s.is_text())));
        let effect = |i: usize| s.effects.as_ref().and_then(|e| e.get(i)).filter(|_| plain).map(|e| e.kind);
        match self {
            Slot::Color(x) => match x.list {
                List::Fills | List::Behind | List::Strokes => s.paint(x).is_some_and(|f| f.kind == Kind::Solid),
                List::Effects => !x.second && effect(x.at).is_some_and(EffectKind::is_shadow),
                List::Guides | List::Icon | List::Solid | List::Tints | List::State | List::Key => false,
            },
            // The canvas gives an artboard its room before it knows of variables.
            Slot::Number(Prop::W | Prop::H) => s.board == Some(false),
            _ => self.of_effect().map_or(!self.places().is_empty(), |(i, k)| effect(i).is_some_and(|e| e.is_shadow() || e.is_blur() && k == 2)),
        }
    }
    /// The official name of the fields it is one of.
    fn scope(self, s: &Seen) -> &'static str {
        match self {
            Slot::Color(x) => match x.list {
                List::Strokes => "STROKE_COLOR",
                List::Effects => "EFFECT_COLOR",
                _ if s.is_text() => "TEXT_FILL",
                _ if s.holds == Some(true) => "FRAME_FILL",
                _ => "SHAPE_FILL",
            },
            Slot::Number(p) => match p {
                Prop::W | Prop::H | Prop::Limit(_) => "WIDTH_HEIGHT",
                Prop::Radius | Prop::Corner(_) => "CORNER_RADIUS",
                Prop::Opacity => "OPACITY",
                Prop::FontSize => "FONT_SIZE",
                Prop::LineHeight => "LINE_HEIGHT",
                Prop::Spacing => "LETTER_SPACING",
                Prop::Effect(..) => "EFFECT_FLOAT",
                _ => "GAP",
            },
        }
    }
    fn kind(self) -> VariableKind {
        if let Slot::Color(_) = self { VariableKind::Color } else { VariableKind::Number }
    }
    /// Whether a variable gives what is needed here. A length without a unit is none in CSS, and an
    /// opacity has none.
    fn suits(self, v: &Variable, worth: &str, scope: &str) -> bool {
        const ALL: &str = "ALL_SCOPES";
        if v.kind != self.kind() || !(v.scopes.is_empty() || v.scopes.iter().any(|s| s == scope || s == ALL || s == "ALL_FILLS" && scope.ends_with("_FILL"))) {
            return false;
        }
        if self.kind() == VariableKind::Color {
            return true;
        }
        let unit = number_of(worth).map(|n| n.1);
        match self {
            Slot::Number(Prop::LineHeight) => !matches!(unit, Some("ms" | "s" | "deg")),
            Slot::Number(Prop::Opacity) => matches!(unit, Some("" | "%")),
            _ => !matches!(unit, Some("" | "ms" | "s" | "deg")),
        }
    }
}
/// Whether a field shows its diamond. A style keeps its values as they are.
pub fn can(c: Cards, slot: Slot) -> bool {
    !c.style && !c.k.now().edit.picked().is_empty() && slot.fits(c.s)
}

#[derive(Clone, Debug)]
pub enum Msg {
    Open(Slot),
    Find(String),
    /// The arrows.
    Go(i32),
    /// The pointer is on this one, or has left it.
    Over(String, bool),
    Take(String),
    Detach,
    /// Asks for the name of a new variable, then as it is typed.
    Name(String),
    Make,
}

#[derive(Default)]
pub struct State {
    slot: Option<Slot>,
    find: String,
    at: usize,
    naming: Option<String>,
    /// What the field was when the list opened: the layers show another while the pointer is on it.
    was: Follows,
    /// The value a new variable takes, as CSS and as the field shows it.
    keeps: (String, String),
    rows: Vec<Row>,
    /// The document that shows a variable it does not have, in a step that is taken back.
    trying: Option<u64>,
}
enum Row {
    Title(String),
    /// Its id, its property, its name, and what it is worth on the first layer.
    One(String, String, String, String),
}
impl State {
    fn ones(&self) -> impl Iterator<Item = (usize, &str, &str)> {
        self.rows.iter().enumerate().filter_map(|(i, r)| if let Row::One(id, prop, ..) = r { Some((i, id.as_str(), prop.as_str())) } else { None })
    }
}

/// Takes back what is only looked at, before anything else is done. `None` is a key nothing took.
pub fn settle(k: &mut Kalka, m: Option<&crate::Msg>) {
    let looks = matches!(m, Some(crate::Msg::Design(super::Msg::Bind(Msg::Over(_, true)))));
    if !looks && let Some(of) = k.design.bind.trying.take() {
        if let Some(t) = k.tabs.iter_mut().find(|t| t.care.id == of) {
            t.edit.doc.cancel()
        }
    }
}
fn look_at(k: &mut Kalka, prop: &str) {
    settle(k, None);
    let Some(slot) = k.design.bind.slot else { return };
    // Words being typed are steps of their own.
    if k.now().edit.typing().is_some() || k.now().edit.doc.is_editing() || k.design.bind.was == Follows::One(prop.into()) {
        return;
    }
    k.redesign("Apply variable", true, |p| p.follow(slot, prop));
    k.design.bind.trying = k.now().edit.doc.is_editing().then(|| k.now().care.id)
}

/// The variables on offer.
fn list(k: &mut Kalka) {
    let b = &k.design.bind;
    let (Some(slot), Some(s)) = (b.slot, k.design.reader.seen.as_ref()) else { return };
    let e = &k.now().edit;
    let Some(first) = e.picked().first() else { return };
    let (scope, q) = (slot.scope(s), b.find.trim().to_lowercase());
    let mut rows = vec![];
    for c in &k.design.modes.vars.collections {
        let from = rows.len();
        for v in &c.variables {
            if !q.is_empty() && !v.name.to_lowercase().contains(&q) {
                continue;
            }
            let worth = e.doc.variable(*first, &v.prop);
            if slot.suits(v, &worth, scope) {
                rows.push(Row::One(v.id.clone(), v.prop.clone(), v.name.clone(), worth))
            }
        }
        if rows.len() > from {
            rows.insert(from, Row::Title(c.name.clone()))
        }
    }
    k.design.bind.rows = rows
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Open(slot) => {
            let pop = shell::Pop::Design(Pop::Bind(slot));
            if k.pop == Some(pop) {
                k.pop = None;
                return;
            }
            k.follow_design();
            let Some(s) = k.design.reader.seen.as_ref() else { return };
            let was = slot.follows(s);
            let mut keeps = Default::default();
            // The first layer's when they do not agree.
            k.redesign("Apply variable", false, |p| keeps = p.worth(slot));
            k.design.bind = State { slot: Some(slot), was: was.clone(), keeps, trying: k.design.bind.trying, ..State::default() };
            list(k);
            let b = &mut k.design.bind;
            let at = b.ones().position(|o| was == Follows::One(o.2.into()));
            b.at = at.unwrap_or(0);
            k.pop = Some(pop)
        }
        Msg::Find(s) => {
            k.design.bind.find = s;
            k.design.bind.at = 0;
            list(k)
        }
        Msg::Go(by) => {
            let b = &mut k.design.bind;
            let many = b.ones().count() as i32;
            if many > 0 {
                b.at = (b.at as i32 + by).rem_euclid(many) as usize;
                let prop = b.ones().nth(b.at).map(|o| o.2.to_string()).unwrap_or_default();
                look_at(k, &prop)
            }
        }
        Msg::Over(prop, true) => {
            let b = &mut k.design.bind;
            let at = b.ones().position(|o| o.2 == prop);
            b.at = at.unwrap_or(b.at);
            look_at(k, &prop)
        }
        // It is taken back already.
        Msg::Over(_, false) => {}
        Msg::Take(prop) => {
            k.pop = None;
            let Some(slot) = k.design.bind.slot else { return };
            k.redesign("Apply variable", false, |p| p.follow(slot, &prop))
        }
        Msg::Detach => {
            k.pop = None;
            let Some(slot) = k.design.bind.slot else { return };
            k.redesign("Detach variable", false, |p| p.own(slot))
        }
        Msg::Name(s) => k.design.bind.naming = Some(s),
        Msg::Make => {
            let b = &mut k.design.bind;
            let name = b.naming.as_deref().unwrap_or("").trim().to_string();
            let (Some(slot), false) = (b.slot, name.is_empty()) else { return };
            let css = std::mem::take(&mut b.keeps.0);
            k.pop = None;
            if k.design.modes.vars.broken {
                k.notice = Some(t("The file of the variables cannot be read: nothing is written over it.").into());
                return;
            }
            k.redesign("Create variable", false, |p| {
                if let Some(prop) = create(&mut p.e.doc, slot.kind(), &name, &css) {
                    p.follow(slot, &prop)
                }
            })
        }
    }
}
/// Makes a variable where others of its kind are; gives its property.
fn create(d: &mut Doc, kind: VariableKind, name: &str, css: &str) -> Option<String> {
    let mut all = Variables::of(d);
    let at = match all.collections.iter().position(|c| c.variables.iter().any(|v| v.kind == kind)) {
        Some(at) => at,
        None => all.add_collection(d, t(if kind == VariableKind::Color { "Colors" } else { "Numbers" })),
    };
    let id = all.add(d, at, name, kind, css);
    all.save(d, "Create variable");
    all.get(&id).map(|v| v.prop.clone())
}

impl Pen<'_> {
    /// What a field is on the first layer: as CSS, and as it is shown.
    fn worth(&mut self, slot: Slot) -> (String, String) {
        let ids = self.ids();
        let Some(s) = Seen::of_all(self.e, &ids[..ids.len().min(1)], self.rules, self.at) else { return Default::default() };
        match slot {
            Slot::Color(x) => s.paint(x).map(|f| (f.ink().css(), format!("#{}", f.color.digits()))).unwrap_or_default(),
            Slot::Number(p) => {
                let v = p.of(&s).unwrap_or(0.0);
                let css = match p {
                    Prop::Opacity => value::show(v / 100.0, 4),
                    Prop::Spacing => letters::spacing_css(s.spacing.unwrap_or((v, Measure::Pixels))),
                    Prop::LineHeight => match s.line {
                        Some((v, Measure::Percent)) => value::show(v / 100.0, 4),
                        Some((v, Measure::Pixels)) => value::to_px(v),
                        _ => "1.5".into(),
                    },
                    _ => value::to_px(v),
                };
                (css, value::show(v, 2))
            }
        }
    }
    /// Has a field be a variable, on every layer.
    fn follow(&mut self, slot: Slot, prop: &str) {
        let css = format!("var({prop})");
        match slot {
            Slot::Color(x) => {
                let c = self.ids().first().and_then(|id| Rgba::parse(&self.e.doc.variable(*id, prop)));
                self.paint(x, |f| {
                    f.follows = Some(prop.into());
                    if let Some(c) = c {
                        (f.color, f.opacity) = (c.opaque(), c.a)
                    }
                })
            }
            Slot::Number(Prop::FontSize) => self.wear(&[(CSS[18], css)]),
            Slot::Number(Prop::Spacing) => self.wear(&[(CSS[19], css)]),
            Slot::Number(p) => {
                if let Some((i, k)) = slot.of_effect() {
                    return self.effect(i, |e| e.follows[k] = Some(prop.into()));
                }
                for id in self.ids() {
                    match p {
                        Prop::PadAcross | Prop::PadDown | Prop::Pad(_) | Prop::Radius | Prop::Corner(_) | Prop::Gap(_) => self.sides(id, p, Give::Variable(prop)),
                        _ => {
                            let (at, across) = (self.at, p == Prop::W);
                            if matches!(p, Prop::W | Prop::H) && flow::sizing(Said { doc: &self.e.doc, rules: self.rules }, id, across) != Sizing::Fixed {
                                flow::set_sizing(&mut self.e.doc, self.rules, id, across, Sizing::Fixed, &|d, i| at.of(d, i))
                            }
                            let all: Vec<(&str, String)> = slot.places().iter().map(|i| (CSS[*i], css.clone())).collect();
                            props::restyle(&mut self.e.doc, id, &all)
                        }
                    }
                }
            }
        }
    }
    /// Keeps the value of a field without its variable.
    fn own(&mut self, slot: Slot) {
        let shown = if let Slot::Number(p) = slot { p.of(self.seen) } else { None };
        match slot {
            Slot::Color(x) => self.paint(x, |f| f.follows = None),
            Slot::Number(p @ (Prop::FontSize | Prop::Spacing)) => {
                if let Some(v) = shown {
                    self.set(p, v)
                }
            }
            Slot::Number(p) => {
                if let Some((i, k)) = slot.of_effect() {
                    return self.effect(i, |e| e.follows[k] = None);
                }
                for id in self.ids() {
                    match p {
                        Prop::PadAcross | Prop::PadDown | Prop::Pad(_) | Prop::Radius | Prop::Corner(_) | Prop::Gap(_) => self.sides(id, p, Give::Own),
                        _ => {
                            let s = Said { doc: &self.e.doc, rules: self.rules };
                            let all: Vec<(&str, String)> = slot.places().iter().map(|i| (CSS[*i], s.get(id, CSS[*i]).into_owned())).collect();
                            props::restyle(&mut self.e.doc, id, &all)
                        }
                    }
                }
            }
        }
    }
}

// ---- on screen

fn m(m: Msg) -> crate::Msg {
    msg(super::Msg::Bind(m))
}
/// The name of the variable a field is, and whether the document has it.
fn name_of(k: &Kalka, f: &Follows) -> Option<(String, bool)> {
    let Follows::One(prop) = f else { return None };
    Some(k.design.modes.vars.by_prop(prop).map_or_else(|| (prop.clone(), false), |v| (v.name.clone(), true)))
}
/// Whether a field was left with the name it shows, that a variable called `16` or `beef` gives it.
pub fn is_name(k: &Kalka, slot: Slot, typed: &str) -> bool {
    let f = k.design.hand().seen.as_ref().map(|s| slot.follows(s)).unwrap_or_default();
    name_of(k, &f).is_some_and(|n| n.0 == typed)
}
fn ink_of(there: bool) -> Ink {
    if there { COMPONENT } else { DANGER }
}
fn shows(ui: &U, c: Cards, slot: Slot) -> bool {
    ui.hot() || c.is_open(Pop::Bind(slot)) || matches!(slot.follows(c.s), Follows::One(_))
}
/// What a field shows when it is a variable, and the room of its diamond. In what holds the field.
pub fn dress(ui: &U, c: Cards, slot: Slot, look: Look) -> (Option<String>, Look) {
    if !shows(ui, c, slot) {
        return (None, look);
    }
    let look = Look { unit: "", room: 24.0, ..look };
    match name_of(c.k, &slot.follows(c.s)) {
        Some((name, there)) => (Some(name), Look { prose: true, ink: Some(ink_of(there)), ..look }),
        None => (None, look),
    }
}
/// The diamond, out of sight until the pointer is on the field, unless the field is a variable.
pub fn button(ui: &mut U, c: Cards, slot: Slot) {
    if !shows(ui, c, slot) {
        return;
    }
    let open = c.is_open(Pop::Bind(slot));
    let name = name_of(c.k, &slot.follows(c.s));
    ui.stack("diamond", bx().size(24.0, 28.0).center(), |ui| {
        ui.row("b", bx().size(20.0, 20.0).center().round(4.0).bg(if open { PILL } else { Ink::CLEAR }).hover(PILL), |ui| {
            let ink = name.as_ref().map_or(if open { COMPONENT } else { INK_MUTED }, |n| ink_of(n.1));
            ui.icon(if name.is_some() { Icon::Diamond } else { Icon::DiamondPlus }, 12.0, ink);
        })
        .tip(t("Apply variable"), "")
        .on_press(move |_| m(Msg::Open(slot)));
        if open {
            view(c.k, ui)
        }
    });
}
/// The code of a colour, or the variable it is.
pub fn hex(ui: &mut U, c: Cards, x: Spot, f: &Fill) {
    let slot = Slot::Color(x);
    if !can(c, slot) {
        // A style says which variable it takes its colour from.
        if let Some((name, there)) = name_of(c.k, &slot.follows(c.s)).filter(|_| c.style) {
            ui.row("code", bx().fill().h(28.0).mid().gap(6.0), |ui| {
                ui.icon(Icon::Diamond, 12.0, ink_of(there));
                ui.text(name, txt(13.0).color(ink_of(there)).fill());
            });
            return;
        }
        return super::paints::hex_field(ui, "hex", x, None, &f.color.digits(), bx().fill());
    }
    ui.row("code", bx().fill().h(28.0).mid(), |ui| {
        let (name, look) = dress(ui, c, slot, Look::default());
        let shown = name.unwrap_or_else(|| f.color.digits());
        ui.field("hex", &shown, Field::new(txt(13.0).color(look.ink.unwrap_or(INK))).select_all().at(bx().fill())).on_commit(move |s| msg(super::Msg::Color(x, None, s)));
        button(ui, c, slot)
    });
}

fn view(k: &Kalka, ui: &mut U) {
    const W: f32 = 256.0;
    const ROW: f32 = 28.0;
    let b = &k.design.bind;
    let on = b.ones().nth(b.at);
    ui.popover("variables", Float::BesideLeft(8.0), bx().w(W), CLOSE, |ui| {
        popover_title(ui, "Apply variable");
        ui.row("search", bx().fill_w().h(44.0).mid().pad_xy(8.0, 0.0), |ui| {
            ui.row("box", bx().fill().h(28.0).mid().gap(6.0).pad_xy(8.0, 0.0).round(6.0).bg(FIELD), |ui| {
                ui.icon(Icon::Search, 14.0, INK_MUTED);
                let take = on.map_or(CLOSE, |o| m(Msg::Take(o.2.into())));
                let q = Field::new(txt(13.0)).hint(t("Search variables…")).at(bx().fill());
                ui.field("q", &b.find, if b.naming.is_none() { q.auto() } else { q })
                    .on_text(|s| m(Msg::Find(s)))
                    .on_key(Key::Down, Mods::NONE, m(Msg::Go(1)))
                    .on_key(Key::Up, Mods::NONE, m(Msg::Go(-1)))
                    .on_key(Key::Enter, Mods::NONE, take);
            });
        });
        ui.row("in", bx().fill_w().pads(5.0, 0.0, 5.0, 5.0), |ui| {
            if b.rows.is_empty() {
                ui.row("none", bx().fill_w().h(ROW).mid().pad_xy(9.0, 0.0), |ui| {
                    ui.text(t("No variables found"), txt(12.0).color(INK_MUTED));
                });
                return;
            }
            let at = on.map(|o| (o.0, 1 + o.0 as u64));
            ui.list("all", bx().fill_w().h((b.rows.len() as f32 * ROW).min(ROW * 8.5)), b.rows.len(), ROW, at, |ui, n| {
                let row = bx().fill_w().h(ROW).mid().gap(8.0).pad_xy(9.0, 0.0);
                match &b.rows[n] {
                    Row::Title(name) => {
                        ui.row(n, row, |ui| {
                            ui.text(name.clone(), txt(12.0).color(INK_FAINT));
                        });
                    }
                    Row::One(_, prop, name, worth) => {
                        let prop = prop.clone();
                        ui.row(n, row.round(6.0).bg(if at.is_some_and(|a| a.0 == n) { MENU_HOVER } else { Ink::CLEAR }).hover(MENU_HOVER), |ui| {
                            if let Some(Slot::Color(_)) = b.slot {
                                let f = Rgba::parse(worth).map_or_else(Fill::default, |c| Fill { opacity: c.a, ..Fill::solid(c.opaque()) });
                                ui.paint("color", bx().size(14.0, 14.0), move |p, r| swatch::swatch(p, r, 4.0, &f));
                                ui.text(name.clone(), txt(13.0).fill());
                            } else {
                                ui.icon(Icon::Diamond, 14.0, COMPONENT);
                                ui.text(name.clone(), txt(13.0).fill());
                                ui.text(worth.clone(), txt(12.0).color(INK_FAINT));
                            }
                            if b.was == Follows::One(prop.clone()) {
                                ui.icon(Icon::Tick, 14.0, INK);
                            }
                        })
                        .on_click(m(Msg::Take(prop.clone())))
                        .on_hover(move |on| m(Msg::Over(prop.clone(), on)));
                    }
                }
            });
        });
        ui.hline();
        ui.col("foot", bx().fill_w().pad(5.0), |ui| {
            if b.was != Follows::Nothing {
                foot(ui, "detach", Icon::Unlink, t("Detach variable").into(), m(Msg::Detach))
            }
            let Some(name) = &b.naming else {
                let words = if let Some(Slot::Color(_)) = b.slot { "Make {0} a color variable" } else { "Make {0} a number variable" };
                return foot(ui, "new", Icon::Plus, say(words, &[&b.keeps.1]), m(Msg::Name(String::new())));
            };
            ui.row("make", bx().fill_w().h(36.0).mid().gap(6.0).pad_xy(3.0, 0.0), |ui| {
                ui.row("box", bx().fill().h(28.0).mid().pad_xy(8.0, 0.0).round(6.0).bg(FIELD), |ui| {
                    ui.field("name", name, Field::new(txt(13.0)).hint(t("Variable name")).auto().at(bx().fill())).on_text(|s| m(Msg::Name(s))).on_key(Key::Enter, Mods::NONE, m(Msg::Make));
                });
                if !name.trim().is_empty() {
                    ui.text_button("ok", t("Create"), true, m(Msg::Make));
                }
            });
        });
    });
}
fn foot(ui: &mut U, key: &str, icon: Icon, words: String, say: crate::Msg) {
    ui.row(key, bx().fill_w().h(28.0).mid().gap(8.0).pad_xy(9.0, 0.0).round(6.0).hover(MENU_HOVER), |ui| {
        ui.icon(icon, 14.0, INK_MUTED);
        ui.text(words, txt(13.0).color(INK_MUTED).fill());
    })
    .on_click(say);
}

#[cfg(test)]
mod tests {
    use super::*;
    use kalka_ui::Harness;
    use std::sync::Arc;

    const LAYERS: &str = "<div data-kalka-name='Card' style='position:absolute;left:20px;top:20px;width:200px;height:120px;display:flex;gap:8px;padding:10px 20px;border-radius:6px;background:#335ceb;box-shadow:0 4px 12px 0 #00000040'></div>\
<div data-kalka-name='Other' style='position:absolute;left:20px;top:160px;width:90px;height:40px;opacity:0.5;background:#ffffff'></div>\
<p data-kalka-name='Words' style='position:absolute;left:20px;top:220px;font-size:16px;line-height:1.5'>Hello <b>you</b></p>";

    struct Desk {
        h: Harness<Kalka>,
    }
    fn desk() -> Option<Desk> {
        let mut d = kalka_files::blank();
        let board = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 400.0, 300.0));
        d.read_nodes(LAYERS, board);
        let mut v = Variables::of(&d);
        let c = v.add_collection(&mut d, "Theme");
        for (name, kind, css) in [("brand/primary", VariableKind::Color, "#e5484d"), ("space/small", VariableKind::Number, "16px"), ("space/large", VariableKind::Number, "32px"), ("faded", VariableKind::Number, "0.4"), ("slow", VariableKind::Number, "300ms"), ("16", VariableKind::Number, "24px")] {
            v.add(&mut d, c, name, kind, css);
        }
        d.start_history();
        d.begin("Variables");
        v.save(&mut d, "Variables");
        d.commit();
        let mut k = Kalka::new(Arc::new(|| {}));
        k.add(crate::state::Tab::new(d, None));
        let mut h = Harness::new(k, 1440.0, 1100.0);
        h.open_gpu().then_some(Desk { h })
    }
    impl Desk {
        fn id(&self, name: &str) -> Id {
            let e = &self.h.app.now().edit;
            e.doc.walk(e.body()).find(|i| e.doc.is_layer(*i) && e.doc.layer_name(*i) == name).unwrap()
        }
        fn calm(&mut self) {
            self.h.frame();
            // On a computer that has much to do, layers are read again a little later.
            self.h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()) && k.design.reader.is_up_to(&k.now().edit));
            self.h.frame();
            // On a slow computer the panel puts off reading the layer again.
            for _ in 0..50 {
                if !self.h.app.follow_design() {
                    break;
                }
                kalka_here::thread::sleep(std::time::Duration::from_millis(5))
            }
            self.h.frame()
        }
        fn pick(&mut self, name: &str) {
            self.calm();
            let id = self.id(name);
            self.h.app.now_mut().edit.pick([id]);
            self.calm()
        }
        fn say(&mut self, m: Msg) {
            settle(&mut self.h.app, Some(&crate::Msg::Design(super::super::Msg::Bind(m.clone()))));
            update(&mut self.h.app, m);
            self.calm()
        }
        fn style(&self, name: &str) -> String {
            let d = &self.h.app.now().edit.doc;
            d.attr(self.id(name), kalka_doc::name::STYLE).to_string()
        }
        fn offered(&self) -> Vec<String> {
            self.h.app.design.bind.rows.iter().filter_map(|r| if let Row::One(_, _, n, _) = r { Some(n.clone()) } else { None }).collect()
        }
        fn prop(&self, name: &str) -> String {
            self.h.app.design.modes.vars.all().find(|v| v.1.name == name).unwrap().1.prop.clone()
        }
        fn bind(&mut self, slot: Slot, name: &str) {
            self.say(Msg::Open(slot));
            let prop = self.prop(name);
            self.say(Msg::Take(prop))
        }
        fn shot(&mut self, name: &str) {
            let Ok(folder) = std::env::var("KALKA_SHOTS") else { return };
            self.h.scale = 2.0;
            for _ in 0..3 {
                self.h.pixels();
                self.calm()
            }
            self.h.shot(&format!("{folder}/{name}.png"));
            self.h.scale = 1.0;
            self.calm()
        }
    }
    const FILL: Slot = Slot::Color(Spot::new(List::Fills, 0));

    #[test]
    fn a_side_keeps_the_variables_of_the_others() {
        let Some(mut d) = desk() else { return };
        d.pick("Card");
        d.bind(Slot::Number(Prop::PadAcross), "space/large");
        let s = d.style("Card");
        assert!(s.contains("padding-left: var(--spacing-large)") && s.contains("padding-right: var(--spacing-large)"), "{s}");
        d.h.app.redesign("Set", false, |p| p.set(Prop::Pad(0), 4.0));
        d.calm();
        let s = d.style("Card");
        assert!(s.contains("padding: 4px 32px 10px") && s.contains("padding-left: var(--spacing-large)"), "{s}");
        d.h.app.redesign("Set", false, |p| p.set(Prop::Pad(3), 5.0));
        d.calm();
        let s = d.style("Card");
        assert!(!s.contains("padding-left") && s.contains("padding-right: var(--spacing-large)"), "{s}");
        d.bind(Slot::Number(Prop::Gap(0)), "space/small");
        d.bind(Slot::Number(Prop::Radius), "space/small");
        let s = d.style("Card");
        assert!(s.contains("gap: var(--spacing-small)") && s.contains("border-radius: var(--spacing-small)") && !s.contains("border-top-left"), "{s}");
        assert!(d.h.sees("space/small"));
        d.shot("bind-fields");
        // Detached, its value stays.
        d.say(Msg::Open(Slot::Number(Prop::Radius)));
        d.say(Msg::Detach);
        assert!(d.style("Card").contains("border-radius: 16px"), "{}", d.style("Card"));
        d.h.app.now_mut().edit.undo();
        assert!(d.style("Card").contains("border-radius: var("));
    }

    #[test]
    fn colors_and_shadows_are_variables_too() {
        let Some(mut d) = desk() else { return };
        d.pick("Card");
        d.say(Msg::Open(FILL));
        assert_eq!(d.offered(), ["brand/primary"]);
        d.shot("bind-color");
        // The pointer on it shows it on the layer, and leaves no trace.
        let (was, steps, prop) = (d.style("Card"), d.h.app.now().edit.doc.steps(), d.prop("brand/primary"));
        d.say(Msg::Over(prop.clone(), true));
        assert!(d.style("Card").contains("var(--color-brand-primary)"));
        d.say(Msg::Over(prop.clone(), false));
        assert_eq!((d.style("Card"), d.h.app.now().edit.doc.steps()), (was.clone(), steps));
        d.say(Msg::Over(prop, true));
        settle(&mut d.h.app, Some(&CLOSE));
        d.h.app.pop = None;
        d.calm();
        assert_eq!((d.style("Card"), d.h.app.now().edit.doc.steps()), (was, steps));
        d.bind(FILL, "brand/primary");
        assert!(d.style("Card").contains("background: var(--color-brand-primary)") || d.style("Card").contains("background-color: var(--color-brand-primary)"), "{}", d.style("Card"));
        assert!(d.h.sees("brand/primary"));
        d.bind(Slot::Number(Prop::Effect(0, Part::Radius)), "space/large");
        assert!(d.style("Card").contains("4px var(--spacing-large)"), "{}", d.style("Card"));
        // A colour typed over it takes its place.
        d.h.click_text("brand/primary");
        d.h.type_text("00ff00");
        d.h.key(Key::Enter, Mods::NONE);
        d.calm();
        assert!(d.style("Card").to_lowercase().contains("#00ff00"), "{}", d.style("Card"));
    }

    #[test]
    fn what_is_offered_goes_with_the_field() {
        let Some(mut d) = desk() else { return };
        d.pick("Other");
        d.say(Msg::Open(Slot::Number(Prop::Opacity)));
        assert_eq!(d.offered(), ["faded"]);
        d.say(Msg::Take(d.prop("faded")));
        assert!(d.style("Other").contains("opacity: var(--faded)"));
        d.say(Msg::Open(Slot::Number(Prop::W)));
        assert_eq!(d.offered(), ["space/small", "space/large", "16"]);
        d.say(Msg::Find("LARGE".into()));
        assert_eq!(d.offered(), ["space/large"]);
        d.shot("bind-find");
        d.say(Msg::Take(d.prop("16")));
        // It is called as a number: leaving its field changes nothing.
        d.h.click_text("16");
        d.h.key(Key::Enter, Mods::NONE);
        d.calm();
        assert!(d.style("Other").contains("width: var("), "{}", d.style("Other"));
        // A new one takes the value there is.
        d.say(Msg::Open(Slot::Number(Prop::H)));
        assert!(d.h.sees("Make 40 a number variable"));
        d.say(Msg::Name(String::new()));
        d.h.type_text("row");
        d.shot("bind-make");
        d.h.key(Key::Enter, Mods::NONE);
        d.calm();
        assert!(d.style("Other").contains("height: var(--row)"), "{}", d.style("Other"));
        let v = &d.h.app.design.modes.vars;
        assert_eq!(v.by_prop("--row").map(|v| v.values[0].as_str()), Some("40px"));
        d.h.app.now_mut().edit.undo();
        d.calm();
        assert!(d.h.app.design.modes.vars.by_prop("--row").is_none() && d.style("Other").contains("height: 40px"));
        // An artboard has none for its size.
        d.pick("Home");
        let s = d.h.app.design.reader.seen.as_ref().unwrap();
        assert!(!Slot::Number(Prop::W).fits(s) && Slot::Number(Prop::Opacity).fits(s));
    }

    #[test]
    fn words_have_variables() {
        let Some(mut d) = desk() else { return };
        d.pick("Words");
        d.bind(Slot::Number(Prop::FontSize), "space/large");
        d.bind(Slot::Number(Prop::LineHeight), "space/large");
        d.bind(FILL, "brand/primary");
        let s = d.style("Words");
        assert!(s.contains("font-size: var(--spacing-large)") && s.contains("line-height: var(--spacing-large)") && s.contains("color: var(--color-brand-primary)"), "{s}");
        let seen = d.h.app.design.reader.seen.as_ref().unwrap();
        assert_eq!((seen.size, Slot::Number(Prop::FontSize).follows(seen)), (Some(32.0), Follows::One("--spacing-large".into())));
        d.shot("bind-words");
        d.say(Msg::Open(Slot::Number(Prop::FontSize)));
        d.say(Msg::Detach);
        assert!(d.style("Words").contains("font-size: 32px"));
    }

    #[test]
    fn a_blur_follows_a_variable() {
        let Some(mut d) = desk() else { return };
        d.pick("Other");
        let id = d.id("Other");
        d.h.app.now_mut().edit.doc.begin("Blur");
        d.h.app.now_mut().edit.doc.set_style(id, "filter", "blur(4px)");
        d.h.app.now_mut().edit.doc.commit();
        d.calm();
        let slot = Slot::Number(Prop::Effect(0, Part::Radius));
        let prop = d.prop("space/small");
        d.say(Msg::Open(slot));
        assert_eq!(d.offered().iter().filter(|n| n.starts_with("space") || *n == "faded").count(), 2);
        d.say(Msg::Take(prop.clone()));
        let said = |d: &Desk| d.h.app.now().edit.doc.style(id, "filter").to_string();
        assert_eq!(said(&d), format!("blur(calc(var({prop}) / 2))"));
        let seen = |d: &Desk| d.h.app.design.reader.seen.as_ref().map(|s| (s.effects.as_ref().unwrap()[0].radius, slot.follows(s))).unwrap();
        assert_eq!(seen(&d), (16.0, Follows::One(prop)));
        let painted = d.h.app.now().edit.doc.attr(id, kalka_doc::name::KALKA_PROPS).to_string();
        assert_eq!(painted, "", "CSS says it all");
        d.say(Msg::Open(slot));
        d.say(Msg::Detach);
        assert_eq!((said(&d), seen(&d)), ("blur(8px)".into(), (16.0, Follows::Nothing)))
    }
}
