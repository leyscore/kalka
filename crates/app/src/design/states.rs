// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How a layer looks under the pointer, on other screens, and what is drawn before and after its content.
//! The canvas shows the state that is open. `kalka_element` reads and writes the rules of the artboard.
use super::bits::*;
use super::write::{List, Pen, Spot};
use super::{Pop, paints, picker};
use crate::state::Tab;
use crate::words::say;
use crate::{Kalka, t};
use kalka_canvas::{AsIf, Canvas};
use kalka_doc::{Doc, Id};
use kalka_edit::Editor;
use kalka_element::{Media, NewState, State as Case, add_state, is_value, read_media, remove_state, set_value, states_of, width_for, windows_of};
use kalka_style::Rgba;
use kalka_style::value::show;
use kalka_ui::theme::*;
use kalka_ui::{Edit, Icon, Ink, Item, Look, Painter, Rect, bx, txt};

#[derive(Clone, Debug)]
pub enum Msg {
    Add(NewState),
    /// Opens a state, or closes the one that is.
    Turn(String),
    Remove(String),
    /// Gives the open state a property, with a value to start from.
    Start(&'static str),
    Drop(String),
    /// A property to type, for those the menu does not offer.
    Other,
    Typed(Edit),
    /// The layer is named: the keyboard may leave a field because another was picked.
    Value(Id, String, Edit),
}

/// The state open in the panel: what a control changes.
#[derive(Clone, PartialEq, Debug)]
pub struct Opened {
    pub key: String,
    pub values: Vec<(String, String)>,
    /// As it was asked for, while no rule says anything of it.
    new: Option<NewState>,
    /// The values are those of actions of the prototype: of which, for each.
    pub actions: Vec<crate::proto::At>,
}
impl Opened {
    pub fn of_actions(all: Vec<(crate::proto::At, (String, String))>) -> Option<Opened> {
        let (actions, values): (Vec<_>, _) = all.into_iter().unzip();
        (!actions.is_empty()).then(|| Opened { key: String::new(), values, new: None, actions })
    }
}

#[derive(Default)]
pub struct State {
    /// What the canvas was last asked to show, and in which tab.
    asked: Option<(u64, AsIf)>,
    of: (u64, usize, Option<Id>),
    all: Vec<Case>,
    open: String,
    /// One chosen in the menu, of which no rule says anything yet.
    new: Option<NewState>,
    typing: bool,
}
impl State {
    pub fn follow(&mut self, tab: usize, e: &Editor) {
        let one = if let [id] = e.picked() { Some(*id).filter(|i| e.doc.artboard_of(*i).is_some()) } else { None };
        let same = self.of.1 == tab && self.of.2 == one;
        // A gesture changes the document at each frame. Only one that changes the open state is followed.
        if same && (self.of.0 == e.doc.rev() || self.open.is_empty() && e.doc.is_editing()) {
            return;
        }
        if !same {
            *self = State { of: (0, tab, one), ..State::default() }
        }
        self.of.0 = e.doc.rev();
        self.read(&e.doc)
    }
    fn read(&mut self, d: &Doc) {
        self.all = self.of.2.map_or(vec![], |i| states_of(d, i));
        // Kalka itself says this of all that a page of the web holds.
        self.all.retain(|s| !matches!(&s.values[..], [(n, v)] if n == "box-sizing" && v == "revert"));
        // Nor is what stands before or after there without its content: a reset names them for every element.
        self.all.retain(|s| !matches!(&*s.pseudo, "before" | "after") || s.others > 0 || s.values.iter().any(|v| v.0 == "content"));
        if let (Some(id), Some(n)) = (self.of.2, &self.new) {
            let s = n.of(id);
            if self.all.iter().all(|x| x.key != s.key) {
                self.all.push(s)
            }
        }
    }
    /// What the layer looks like while it is used: under the pointer, pressed, with the keyboard.
    pub fn uses(&self) -> impl Iterator<Item = &Case> {
        self.all.iter().filter(|s| is_use(s))
    }
    pub fn is_open(&self, s: &Case) -> bool {
        self.open == s.key
    }
    /// The Prototype tab shows it too.
    pub fn is_use_open(&self) -> bool {
        self.shown().is_some_and(is_use)
    }
    /// Closes the one that is.
    pub fn close(&mut self) {
        self.open.clear()
    }
    fn shown(&self) -> Option<&Case> {
        self.all.iter().find(|s| s.key == self.open)
    }
    pub fn opened(&self) -> Option<Opened> {
        let s = self.shown()?;
        Some(Opened { key: s.key.clone(), values: s.values.clone(), new: self.new.clone().filter(|_| s.values.is_empty()), actions: vec![] })
    }
    /// What the canvas makes as if it happened.
    pub fn as_if(&self, d: &Doc) -> AsIf {
        let Some((s, id)) = self.shown().zip(self.of.2) else { return AsIf::default() };
        let wide = d.artboard_of(id).filter(|_| !s.media.is_empty()).map(|b| {
            let own = kalka_style::value::px(d.style(b, "width")).unwrap_or(0.0);
            (b, width_for(&s.media, own))
        });
        AsIf { on: s.on.iter().map(|o| (o.node, o.name.clone())).collect(), wide, ..AsIf::default() }
    }
}

fn is_use(s: &Case) -> bool {
    s.media.is_empty() && s.pseudo.is_empty() && matches!(&s.on[..], [o] if matches!(&*o.name, "hover" | "active" | "focus" | "focus-visible"))
}
/// The properties it changes, in words.
pub fn changes(s: &Case) -> String {
    properties_of(&s.values)
}
pub fn properties_of(values: &[(String, String)]) -> String {
    let mut all: Vec<&str> = values.iter().map(|v| property(&v.0)).collect();
    all.dedup();
    all.join(", ")
}

/// Says over the artboard, at the end of its name, that the canvas does not show it at rest.
pub fn sign(k: &Kalka, canvas: &Canvas, p: &mut Painter, r: Rect) {
    let (tab, s) = (k.now(), &k.design.states);
    if tab.as_if.on.is_empty() && tab.as_if.wide.is_none() {
        return;
    }
    let (e, Some((id, x))) = (&tab.edit, s.of.2.zip(s.shown())) else { return };
    let Some(b) = e.doc.artboard_of(id).and_then(|b| canvas.rect_of(&e.doc, b)) else { return };
    let v = e.camera.rect_to_view(b);
    let (words, look) = (say("Preview: {0}", &[&name_of(&e.doc, id, x)]), txt(11.0).medium().color(Ink::WHITE));
    let w = p.width(&words, look) + 14.0;
    let at = Rect::new(r.x + v.right().min(r.w - 8.0) - w, r.y + (v.y - 26.0).max(8.0), w, 20.0);
    p.round(at, 6.0, ACCENT);
    p.words_in(&words, look, at.x + 7.0, at.y + (20.0 - look.line_height()) / 2.0, w);
}

/// Screens offered to an artboard that has none of its own.
const USUAL: [&str; 2] = ["(max-width: 900px)", "(max-width: 600px)"];
/// What people change most in a state.
const NAMES: [(&str, &str); 18] = [
    ("background", "Background"),
    ("background-color", "Background"),
    ("color", "Text color"),
    ("opacity", "Opacity"),
    ("transform", "Move or scale"),
    ("border-color", "Border color"),
    ("box-shadow", "Shadow"),
    ("width", "Width"),
    ("height", "Height"),
    ("padding", "Padding"),
    ("gap", "Gap"),
    ("font-size", "Text size"),
    ("border-radius", "Corner radius"),
    ("display", "Display"),
    ("flex-direction", "Direction"),
    ("content", "Content"),
    ("outline", "Outline"),
    ("text-decoration", "Text decoration"),
];
pub fn property(name: &str) -> &str {
    NAMES.iter().find(|n| n.0 == name).map_or(name, |n| t(n.1))
}
/// Those the menu offers to a state that does not set them yet.
fn offered(s: &Case) -> impl Iterator<Item = &'static str> {
    let all: &[&str] = if !s.pseudo.is_empty() {
        &["content", "color", "background-color", "font-size", "width", "height", "border-radius", "display"]
    } else if !s.media.is_empty() {
        &["font-size", "width", "padding", "gap", "flex-direction", "display", "background-color", "color"]
    } else {
        &["background-color", "color", "border-color", "opacity", "transform", "box-shadow", "text-decoration", "outline"]
    };
    all.iter().copied().filter(|n| !s.values.iter().any(|v| v.0 == *n || *n == "background-color" && v.0 == "background"))
}
/// A value whose effect shows, or what the layer has.
pub fn first_value(d: &Doc, id: Id, name: &str) -> String {
    let said = |n: &str| if n == "background-color" { d.last_look(id, &["background", n]).map_or_else(Default::default, |l| d.solve(id, l.1)) } else { d.look(id, n) };
    let color = |n: &str, other: &str| Some(said(n)).filter(|c| Rgba::parse(c).is_some_and(|c| c.a > 0.0)).map_or(other.to_string(), Into::into);
    let text = d.is_text_layer(id);
    match name {
        "background-color" => return color("background-color", "#e5e5e5"),
        "color" | "border-color" if text => return color("color", "#111111"),
        "font-size" if text && !d.look(id, name).is_empty() => return d.look(id, name).into(),
        "color" | "border-color" => "#111111",
        "font-size" | "padding" | "gap" => "16px",
        "opacity" => "0.8",
        "transform" => "translateY(-2px)",
        "box-shadow" => "0 8px 24px rgb(0 0 0 / 0.16)",
        "width" => "100%",
        "height" | "border-radius" => "8px",
        "display" => "none",
        "flex-direction" => "column",
        "content" => "\"•\"",
        "outline" => "2px solid currentColor",
        _ => "underline",
    }
    .into()
}

/// Whether what `content` says is more than words: `none`, `attr(title)`, `"a" counter(b)`.
fn is_code(v: &str) -> bool {
    matches!(v, "none" | "normal") || v.contains(['"', '\'']) || v.ends_with(')') && v.contains('(') && !v.contains(' ')
}
/// A value as it is typed: the words of a `content` go without their quotes.
fn to_type<'a>(name: &str, v: &'a str) -> &'a str {
    let words = v.strip_prefix('"').and_then(|v| v.strip_suffix('"')).filter(|w| name == "content" && !w.is_empty() && !w.contains('\\') && !is_code(w));
    words.unwrap_or(v)
}
pub fn as_typed(name: &str, words: &str) -> String {
    let v = words.trim();
    if name != "content" || is_code(v) { v.into() } else { format!("\"{}\"", v.replace('\\', "\\\\")) }
}
/// `letter-spacing: 1px` in two.
fn property_typed(words: &str) -> Option<(String, String)> {
    let (name, value) = words.split_once(':')?;
    let (name, value) = (name.trim(), value.trim().trim_end_matches(';').trim());
    let is_name = !name.is_empty() && name.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'));
    (is_name && !value.is_empty() && is_value(value)).then(|| (if name.starts_with("--") { name.into() } else { name.to_ascii_lowercase() }, value.into()))
}

/// The screens a window is for, as people say it.
fn screen(m: &Media) -> String {
    let n = |v: f32| show(v, 2);
    match (m.min, m.max) {
        (Some(a), Some(b)) => say("{0} to {1} px", &[&n(a), &n(b)]),
        (Some(a), None) => say("From {0} px", &[&n(a)]),
        (None, Some(900.0)) => say("Tablet, up to {0} px", &[&900]),
        (None, Some(600.0)) => say("Phone, up to {0} px", &[&600]),
        (None, Some(b)) => say("Up to {0} px", &[&n(b)]),
        (None, None) => m.text.clone(),
    }
}
/// `Hover`, `Hover on Card`, `Phone, up to 600 px`.
pub fn name_of(d: &Doc, id: Id, s: &Case) -> String {
    let around = match &*s.pseudo {
        "" => None,
        "before" => Some(t("Before the content").to_string()),
        "after" => Some(t("After the content").into()),
        p => Some(format!("::{p}")),
    };
    let on = s.on.iter().map(|x| {
        let name = match &*x.name {
            "hover" => t("Hover").to_string(),
            "focus" | "focus-visible" => t("Keyboard focus").into(),
            "active" => t("Pressed").into(),
            n => format!(":{n}"),
        };
        if x.node == id { name } else { say("{0} on {1}", &[&name, &d.layer_name(x.node)]) }
    });
    s.media.iter().map(screen).chain(around).chain(on).collect::<Vec<_>>().join(", ")
}

impl Pen<'_> {
    /// Writes the property at a place of what is open: of a state, or of an action.
    pub(super) fn state_at(&mut self, at: usize, value: &str) {
        let (Some(s), [id]) = (&self.seen.state, &self.ids[..]) else { return };
        let Some((name, _)) = s.values.get(at) else { return };
        match s.actions.get(at) {
            Some(a) => crate::proto::set_look(&mut self.e.doc, *id, *a, name, Some(value)),
            None => drop(self.state(name, Some(value))),
        }
    }
    /// Writes a property of the open state, with the rule itself when it is new.
    pub(super) fn state(&mut self, name: &str, value: Option<&str>) -> bool {
        let (Some(s), [id]) = (&self.seen.state, &self.ids[..]) else { return false };
        match (&s.new, value) {
            (Some(n), Some(v)) => add_state(&mut self.e.doc, *id, n, name, v),
            (Some(_), None) => false,
            (None, v) => set_value(&mut self.e.doc, *id, &s.key, name, v),
        }
    }
}
/// The state as the menu gives it, when it could have come from there.
fn as_new(id: Id, s: &Case) -> Option<NewState> {
    let n = match (&s.on[..], &*s.pseudo, &s.media[..]) {
        ([x], ..) => NewState::On(["hover", "focus-visible", "active"].into_iter().find(|n| *n == x.name)?),
        ([], "", [m]) => NewState::Media(m.text.clone()),
        ([], p, _) => NewState::Pseudo(["before", "after"].into_iter().find(|n| *n == p)?),
        _ => return None,
    };
    (n.of(id).key == s.key).then_some(n)
}

fn change(k: &mut Kalka, label: &str, name: &str, value: Option<&str>) {
    let mut done = false;
    k.redesign(label, false, |p| done = p.state(name, value));
    if !done {
        k.notice = Some(t("The code of the page does not take this value.").into())
    }
}
pub fn update(k: &mut Kalka, m: Msg) {
    k.follow_design();
    let Some(id) = k.design.states.of.2 else { return };
    if !matches!(m, Msg::Typed(_) | Msg::Value(..)) {
        k.pop = None
    }
    let s = &mut k.design.states;
    match m {
        Msg::Add(n) => {
            s.open = n.of(id).key;
            s.typing = false;
            if s.shown().is_none() {
                let first = if let NewState::Pseudo(p) = n { Some(if p == "before" { "\"•\"" } else { "\"→\"" }) } else { None };
                s.new = Some(n);
                s.read(&k.tabs[k.tab].edit.doc);
                // Nothing is drawn before or after a layer until it has a content.
                if first.is_some() {
                    change(k, "Add state", "content", first)
                }
            }
            k.design.markup.times += 1
        }
        Msg::Turn(key) => {
            s.typing = false;
            s.open = if s.open == key { String::new() } else { key }
        }
        Msg::Remove(key) => {
            if s.new.as_ref().is_some_and(|n| n.of(id).key == key) {
                s.new = None;
                s.all.retain(|x| x.key != key || !x.values.is_empty())
            }
            if s.open == key {
                s.open.clear()
            }
            if s.all.iter().any(|x| x.key == key) {
                k.redesign("Remove state", false, |p| remove_state(&mut p.e.doc, id, &key))
            }
        }
        Msg::Start(name) => {
            let v = first_value(&k.now().edit.doc, id, name);
            change(k, "Change state", name, Some(&v))
        }
        Msg::Drop(name) => {
            // With its last property the rule goes; the state stays there while the layer is selected.
            if let Some(x) = s.shown().filter(|x| x.values.len() == 1) {
                s.new = as_new(id, x)
            }
            change(k, "Change state", &name, None)
        }
        Msg::Other => s.typing = true,
        Msg::Typed(Edit::Done(words)) => {
            s.typing = false;
            match property_typed(&words) {
                Some((name, v)) => change(k, "Change state", &name, Some(&v)),
                None if words.trim().is_empty() => {}
                None => k.notice = Some(t("Write a property as in CSS: letter-spacing: 1px").into()),
            }
        }
        Msg::Value(of, name, Edit::Done(words)) if of == id => {
            let to = as_typed(&name, &words);
            let was = s.shown().and_then(|x| x.values.iter().find(|v| v.0 == name));
            if !words.trim().is_empty() && was.is_some_and(|w| w.1 != to) {
                change(k, "Change state", &name, Some(&to))
            }
        }
        Msg::Typed(_) | Msg::Value(..) => {}
    }
}
/// The canvas shows the open state, or the page at rest. True when that changed.
pub fn show_on(tab: &mut Tab, s: &mut State, hidden: bool) -> bool {
    let to = if hidden { AsIf::default() } else { s.as_if(&tab.edit.doc) };
    // Only what the panel asks for is its own to change.
    if s.asked.as_ref().is_some_and(|a| a.0 == tab.care.id && a.1 == to) {
        return false;
    }
    s.asked = Some((tab.care.id, to.clone()));
    let changed = tab.as_if != to;
    tab.as_if = to;
    changed
}

pub fn m(x: Msg) -> crate::Msg {
    msg(super::Msg::States(x))
}
/// The states a layer can be given.
pub fn menu(k: &Kalka) -> Vec<Item<crate::Msg>> {
    let e = &k.now().edit;
    let one = |words: String, n: NewState| Item::new(words, m(Msg::Add(n)));
    let mut v = vec![Item::title(t("States"))];
    v.extend([("Hover", "hover"), ("Keyboard focus", "focus-visible"), ("Pressed", "active")].map(|x| one(t(x.0).into(), NewState::On(x.1))));
    v.extend([Item::LINE, Item::title(t("Around the content"))]);
    v.extend([("Before the content", "before"), ("After the content", "after")].map(|x| one(t(x.0).into(), NewState::Pseudo(x.1))));
    v.extend([Item::LINE, Item::title(t("Screens"))]);
    let mut all = e.picked().first().and_then(|i| e.doc.artboard_of(*i)).map_or(vec![], |b| windows_of(&e.doc, b));
    if all.is_empty() {
        all = USUAL.map(read_media).into()
    }
    v.extend(all.iter().map(|x| one(screen(x), NewState::Media(x.text.clone()))));
    v
}
fn properties(s: &Case) -> Vec<Item<crate::Msg>> {
    let mut v: Vec<_> = offered(s).map(|n| Item::new(property(n), m(Msg::Start(n)))).collect();
    if !v.is_empty() {
        v.push(Item::LINE)
    }
    v.push(Item::new(t("Another CSS property"), m(Msg::Other)));
    v
}

/// Whether the layer picked can have states, and has none yet.
pub fn has_none(k: &Kalka) -> bool {
    k.design.states.of.2.is_some() && k.design.states.all.is_empty()
}
pub fn section(ui: &mut U, c: Cards, lined: bool) -> bool {
    let s = &c.k.design.states;
    let Some(id) = s.of.2.filter(|_| !s.all.is_empty() && c.here()) else { return lined };
    ui.col("states", bx().fill_w().gap(2.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, "States and screens", |ui| {
            ui.stack("add", bx(), |ui| {
                let on = c.is_open(Pop::States);
                small(ui, Icon::Plus, "Add a state", on, open(c, Pop::States));
                if on {
                    ui.menu("menu", kalka_ui::Float::UnderRight(4.0), 200.0, menu(c.k), CLOSE)
                }
            });
        });
        for x in &s.all {
            one(ui, c, id, x)
        }
    });
    false
}
fn one(ui: &mut U, c: Cards, id: Id, x: &Case) {
    let s = &c.k.design.states;
    let on = s.open == x.key;
    ui.col(("state", &x.key), bx().fill_w().enter(COMES).settles(), |ui| {
        line(ui, "head", |ui| {
            ui.row("turn", bx().fill_w().h(28.0).mid().gap(6.0), |ui| {
                ui.fold_mark(on, 12.0, INK_MUTED);
                ui.text(name_of(&c.k.now().edit.doc, id, x), txt(13.0).fill());
            })
            .on_click(m(Msg::Turn(x.key.clone())));
            ends(ui, 1, |ui| small(ui, Icon::Minus, "Remove", false, m(Msg::Remove(x.key.clone()))))
        });
        if !on {
            return;
        }
        ui.col("body", bx().fill_w().gap(6.0).pads(18.0, 2.0, 0.0, 8.0).enter(COMES), |ui| body(ui, c, id, x));
    });
}
/// What an open state changes: also the inside of its card in the Prototype tab.
pub fn body(ui: &mut U, c: Cards, id: Id, x: &Case) {
    let s = &c.k.design.states;
    for (at, (name, v)) in x.values.iter().enumerate() {
        // Without its content nothing is drawn before or after a layer.
        let drop = (x.pseudo.is_empty() || name != "content").then(|| m(Msg::Drop(name.clone())));
        let own = name.clone();
        one_value(ui, c, id, at, (name, v), move |e| m(Msg::Value(id, own.clone(), e)), drop)
    }
    if x.values.is_empty() {
        super::modes::hint(ui, "Choose what changes.")
    }
    if s.typing {
        ui.value("typed", "", Look { prose: true, hint: "letter-spacing: 1px", ..Look::default() }, |e| m(Msg::Typed(e)));
    }
    ui.stack("more", bx().h(28.0).settles(), |ui| {
        ui.row("open", bx().h(28.0).mid().gap(6.0), |ui| {
            ui.icon(Icon::Plus, 12.0, INK_MUTED);
            ui.text(t("Add a property"), txt(12.0).color(if ui.hot() { INK } else { INK_MUTED }));
        })
        .on_click(open(c, Pop::StateMore));
        if c.is_open(Pop::StateMore) {
            ui.menu("menu", kalka_ui::Float::Under(4.0), 180.0, properties(x), CLOSE)
        }
    });
    if x.others > 0 {
        let words = if x.others == 1 { t("Also changes 1 other layer").into() } else { say("Also changes {0} other layers", &[&x.others]) };
        ui.text(words, txt(12.0).line(18.0).color(INK_MUTED));
    }
}
/// A property with its value, a colour with its square: `at` is its place in what is open.
pub fn one_value(ui: &mut U, c: Cards, id: Id, at: usize, (name, v): (&str, &str), say: impl Fn(Edit) -> crate::Msg + Clone + 'static, drop: Option<crate::Msg>) {
    line(ui, ("value", at, name), |ui| {
        ui.row("name", bx().w(76.0), |ui| {
            ui.text(property(name), txt(12.0).color(INK_MUTED).fill());
        });
        value(ui, c, id, at, name, v, say);
        ends(ui, 1, |ui| {
            if let Some(d) = drop {
                small(ui, Icon::Minus, "Remove", false, d)
            }
        })
    })
}
fn value(ui: &mut U, c: Cards, id: Id, at: usize, name: &str, v: &str, say: impl Fn(Edit) -> crate::Msg + Clone + 'static) {
    let field = move |ui: &mut U, look: Look, v: &str| {
        ui.value(("v", id), v, Look { prose: true, ..look }, say);
    };
    // By its name: a colour half typed must not take its square away.
    let x = Spot::new(List::State, at);
    match c.s.paint(x) {
        Some(f) if name == "background" || name.ends_with("color") => {
            ui.stack("color", bx().fill_w().h(28.0), |ui| {
                field(ui, Look { label: " ", ..Look::default() }, v);
                if c.is_open(Pop::Paint(x)) {
                    picker::view(ui, c, x, &f)
                }
                paints::square(ui, c, x, &f, 16.0)
            });
        }
        _ => field(ui, Look::default(), to_type(name, v)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_and_properties_are_read_as_typed() {
        assert_eq!((to_type("content", "\"→\""), to_type("content", "attr(title)"), to_type("color", "\"a\"")), ("→", "attr(title)", "\"a\""));
        assert_eq!((&*as_typed("content", "New \\ old"), &*as_typed("content", "none"), &*as_typed("width", " 10px ")), ("\"New \\\\ old\"", "none", "10px"));
        assert_eq!(property_typed("Letter-Spacing : 1px;"), Some(("letter-spacing".into(), "1px".into())));
        assert_eq!((property_typed("letter spacing: 1px"), property_typed("color"), property_typed("color: red } body {")), (None, None, None));
    }
}
