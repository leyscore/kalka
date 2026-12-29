// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The controls of a prototype being played: a switch flips, tabs turn, a field takes words. A control is
//! an instance whose component behaves as one (`kalka_parts::Control`). How each was left is kept here,
//! and drawn on the copy of the document that plays: the variant of its state, its words, where a thumb is.
use kalka_doc::{Doc, Id, Name, name};
use kalka_element::{FieldEdit, edit_field};
use kalka_parts::{
    self as parts, Control as Meaning, Drives, Property, PropertyKind, Tie, component_of, control_owner, control_properties, control_shown, driven_by, is_instance, set_of, slot_of, value_of, variant_values, variants,
};
use unicode_segmentation::{GraphemeCursor, UnicodeSegmentation};

/// What is typed in a field, in bytes: where the selection starts, and the caret.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Field {
    pub text: String,
    /// What it says while nothing is typed.
    hint: String,
    pub mark: usize,
    pub caret: usize,
    /// Letters being composed: they are in the words already, not for good.
    pub composed: std::ops::Range<usize>,
}
impl Field {
    /// The selection, from the left.
    pub fn chosen(&self) -> std::ops::Range<usize> {
        self.mark.min(self.caret)..self.mark.max(self.caret)
    }
    /// Puts letters being composed in place of those before, or of the selection.
    fn compose(&mut self, s: &str) {
        if !self.composed.is_empty() {
            (self.mark, self.caret) = (self.composed.start, self.composed.end)
        } else if s.is_empty() {
            return;
        }
        let from = self.chosen().start;
        self.write(s);
        self.composed = from..self.caret
    }
    /// Selects the word the caret is in, the spaces between two, or the whole line.
    fn choose(&mut self, line: bool) {
        (self.mark, self.caret) = if line {
            (self.edge(true), self.edge(false))
        } else {
            let from = self.edge(true);
            let all = || self.text[from..self.edge(false)].split_word_bound_indices().map(|w| (from + w.0, from + w.0 + w.1.len()));
            all().find(|w| self.caret < w.1).or_else(|| all().last()).unwrap_or((self.caret, self.caret))
        }
    }
    fn write(&mut self, s: &str) {
        self.composed = 0..0;
        let r = self.chosen();
        self.caret = r.start + s.len();
        self.mark = self.caret;
        self.text.replace_range(r, s)
    }
    fn say(&mut self, s: String) {
        self.composed = 0..0;
        self.text = s;
        self.caret = self.text.len();
        self.mark = self.caret
    }
    fn step(&self, back: bool) -> usize {
        let mut c = GraphemeCursor::new(self.caret, self.text.len(), true);
        let to = if back { c.prev_boundary(&self.text, 0) } else { c.next_boundary(&self.text, 0) };
        to.ok().flatten().unwrap_or(self.caret)
    }
    /// The start of the word before, or the end of the next one.
    fn word(&self, back: bool) -> usize {
        let mut words = self.text.unicode_word_indices();
        if back { words.take_while(|w| w.0 < self.caret).last().map_or(0, |w| w.0) } else { words.find(|w| w.0 + w.1.len() > self.caret).map_or(self.text.len(), |w| w.0 + w.1.len()) }
    }
    /// The start or the end of the line the caret is on.
    fn edge(&self, back: bool) -> usize {
        if back { self.text[..self.caret].rfind('\n').map_or(0, |i| i + 1) } else { self.text[self.caret..].find('\n').map_or(self.text.len(), |i| self.caret + i) }
    }
    /// The same place a line up or down, by letters: its first place or its last where there is no line.
    fn line(&self, up: bool) -> usize {
        let start = self.edge(true);
        let across = self.text[start..self.caret].graphemes(true).count();
        let on = |from: usize| {
            let line = self.text[from..].split('\n').next().unwrap_or("");
            from + line.graphemes(true).take(across).map(str::len).sum::<usize>()
        };
        if up {
            if start == 0 { 0 } else { on(self.text[..start - 1].rfind('\n').map_or(0, |i| i + 1)) }
        } else {
            let end = self.edge(false);
            if end == self.text.len() { end } else { on(end + 1) }
        }
    }
}

struct Control {
    /// The frame it is in, and the names that lead to it there: a new variant makes new layers.
    frame: Id,
    path: Vec<(String, usize)>,
    node: Id,
    is: Meaning,
    /// What is on or off, by role.
    flags: Vec<(&'static str, bool)>,
    /// The value of its looks when nothing happens to it.
    rest: String,
    /// Drawn as it is when it cannot be used.
    off: bool,
    field: Option<Field>,
    number: f64,
    /// The number of the item or of the tab that is on.
    choice: Option<usize>,
    /// The group it is an item of, and its number there.
    group: Option<(usize, usize)>,
    hovered: bool,
    pressed: bool,
    /// It differs from what is drawn.
    stale: bool,
    /// A field of a page written in HTML: no component says how it looks, the element does.
    html: bool,
    /// It was used: what the end of a hover takes back is drawn again.
    used: bool,
}
impl Control {
    fn kind(&self) -> &'static str {
        self.is.kind.id
    }
    fn is_group(&self) -> bool {
        matches!(self.kind(), "radioGroup" | "toggleGroup" | "accordion")
    }
    /// The role a click on it turns on and off.
    fn main_flag(&self) -> &'static str {
        if self.kind() == "collapsible" { "open" } else { "value" }
    }
    fn flag(&self, role: &str) -> Option<bool> {
        self.flags.iter().find(|f| f.0 == role).map(|f| f.1)
    }
    fn set_flag(&mut self, role: &'static str, on: bool) {
        match self.flags.iter_mut().find(|f| f.0 == role) {
            Some(f) => f.1 = on,
            None => self.flags.push((role, on)),
        }
        self.touch()
    }
    fn touch(&mut self) {
        (self.stale, self.used) = (true, true)
    }
    /// Whether a role that says so is on, now.
    fn is_on(&self, role: &str, on: bool) -> bool {
        if role == "filled" { self.field.as_ref().is_some_and(|f| !f.text.is_empty()) } else { on }
    }
    fn words(&self) -> &'static str {
        if self.kind() == "numberField" { "text" } else { "value" }
    }
    /// The frame that plays a part.
    fn part(&self, d: &Doc, role: &str) -> Option<Id> {
        slot_frame(d, self.node, &self.is.tied(role)?.property)
    }
    fn items(&self, d: &Doc, role: &str) -> Vec<Id> {
        self.part(d, role).map_or(vec![], |f| d.layers(f).collect())
    }
    /// The layer that shows the words of a field.
    fn text_layer(&self, d: &Doc) -> Option<Id> {
        text_for(d, self.node, &self.is.tied(self.words())?.property)
    }
    fn settle(&mut self, n: f64) {
        let r = self.is.range;
        let to = r.min + ((n - r.min) / r.step).round() * r.step;
        // Steps of a tenth do not leave their rounding behind.
        let to = ((to * 1e6).round() / 1e6).clamp(r.min, r.max);
        if let Some(f) = &mut self.field {
            f.say(to.to_string());
            self.touch()
        }
        if to != self.number {
            self.number = to;
            self.touch()
        }
    }
}

/// What a layer is to a control.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Plays {
    Whole,
    Trigger,
    More,
    Less,
    Tab(usize),
}
/// The caret keys, whatever the system calls them.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct With {
    pub shift: bool,
    /// Ctrl, or Command on a Mac.
    pub command: bool,
    /// By words: Ctrl, or Option on a Mac.
    pub words: bool,
}

/// The controls of the frames shown so far, the outer ones first.
#[derive(Default)]
pub struct Controls {
    all: Vec<Control>,
    awake: Vec<Id>,
    /// The one that has the keyboard, and whether a key gave it.
    focus: Option<usize>,
    by_key: bool,
}

/// Whether a layer is a control when it plays.
pub fn is_control(d: &Doc, id: Id) -> bool {
    control_shown(d, id).is_some() || is_html_field(d, id)
}
/// Whether an element of a written page takes words.
pub fn is_html_field(d: &Doc, id: Id) -> bool {
    match d.node(id).tag() {
        "textarea" => true,
        "input" => !matches!(d.attr(id, Name::of("type")).to_ascii_lowercase().as_str(), "button" | "submit" | "reset" | "checkbox" | "radio" | "range" | "color" | "file" | "image" | "hidden"),
        _ => false,
    }
}
fn read_html(d: &Doc, frame: Id, node: Id) -> Control {
    let lines = d.node(node).tag() == "textarea";
    let has = |n| d.has_attr(node, Name::of(n));
    let mut field = Field::default();
    field.say(if lines { d.text_of(node) } else { d.attr(node, Name::of("value")).to_string() });
    let is = Meaning::of_html(lines);
    Control { frame, path: path_in(d, node, frame), node, flags: vec![], rest: String::new(), off: has("disabled") || has("readonly"), field: Some(field), number: 0.0, choice: None, group: None, hovered: false, pressed: false, stale: false, html: true, used: false, is }
}

/// A slot may be in the frame of another, as a slider's range is in its track.
fn slot_frame(d: &Doc, at: Id, slot: &str) -> Option<Id> {
    d.layers(at).find_map(|k| match slot_of(d, k) {
        Some(s) if s == slot => Some(k),
        _ if is_instance(d, k) => None,
        _ => slot_frame(d, k, slot),
    })
}
fn text_for(d: &Doc, at: Id, property: &str) -> Option<Id> {
    d.layers(at).find_map(|k| {
        if d.is_text_layer(k) {
            (driven_by(d, k, Drives::Text).as_deref() == Some(property)).then_some(k)
        } else if is_instance(d, k) {
            None
        } else {
            text_for(d, k, property)
        }
    })
}
fn path_in(d: &Doc, id: Id, frame: Id) -> Vec<(String, usize)> {
    let mut out: Vec<_> = d.up(id).take_while(|i| *i != frame).filter_map(|i| {
        let name = d.layer_name(i);
        let nth = d.layers(d.parent(i)?).take_while(|k| *k != i).filter(|k| d.layer_name(*k) == name).count();
        Some((name, nth))
    }).collect();
    out.reverse();
    out
}
fn at_path(d: &Doc, frame: Id, path: &[(String, usize)]) -> Option<Id> {
    path.iter().try_fold(frame, |at, (name, nth)| d.layers(at).filter(|k| d.layer_name(*k) == *name).nth(*nth))
}
/// Whether a layer is in its page still.
fn is_there(d: &Doc, id: Id) -> bool {
    d.has(id) && d.artboard_of(id).is_some()
}

/// A control as its instance is drawn.
fn read(d: &Doc, frame: Id, node: Id) -> Option<Control> {
    if is_html_field(d, node) {
        return Some(read_html(d, frame, node));
    }
    let is = control_shown(d, node)?;
    let all = control_properties(d, control_owner(d, component_of(d, node)?)?);
    let of = |id: &str| all.iter().find(|p| p.id == id);
    let mut c = Control { frame, path: path_in(d, node, frame), node, flags: vec![], rest: String::new(), off: false, field: None, number: is.range.start, choice: None, group: None, hovered: false, pressed: false, stale: true, html: false, used: false, is };
    for r in c.is.kind.roles.iter().filter(|r| r.takes == parts::Takes::Flag) {
        if let Some((t, p)) = c.is.tied(r.id).and_then(|t| Some((t, of(&t.property)?))) {
            let now = value_of(d, node, p);
            c.flags.push((r.id, if p.kind == PropertyKind::Boolean { now == "true" } else { now == t.on }))
        }
    }
    if let Some((l, p)) = c.is.looks.as_ref().and_then(|l| Some((l, of(&l.property)?))) {
        let drawn = value_of(d, node, p);
        c.off = l.values.get("disabled") == Some(&drawn);
        c.rest = l.values.get("rest").cloned().unwrap_or(drawn)
    }
    if matches!(c.kind(), "textField" | "textarea" | "numberField") {
        let said = c.text_layer(d).map_or(String::new(), |t| d.text_of(t));
        let mut f = Field::default();
        if c.kind() == "numberField" {
            f.say(c.number.to_string())
        } else {
            // Drawn empty, what it says is what to type there.
            match c.flag("filled") {
                Some(false) => f.hint = said,
                _ => f.say(said),
            }
        }
        c.field = Some(f)
    }
    if c.kind() == "tabs" {
        c.choice = Some(0)
    }
    Some(c)
}

impl Controls {
    /// Whether there is one among the frames shown so far.
    pub fn is_empty(&self) -> bool {
        self.all.is_empty()
    }
    /// Brings those of the frames shown to life, and draws those that changed. After every step.
    pub fn tend(&mut self, d: &mut Doc, shown: &[Id]) {
        for f in shown {
            if self.awake.contains(f) || !d.has(*f) {
                continue;
            }
            self.awake.push(*f);
            let first = self.all.len();
            self.all.extend(d.walk(*f).filter_map(|i| read(d, *f, i)));
            for g in first..self.all.len() {
                if self.all[g].is_group() {
                    self.gather(d, g)
                }
            }
        }
        let gone = |c: &Control| !is_there(d, c.node);
        if !self.all.iter().any(|c| c.stale || gone(c)) {
            return;
        }
        d.begin("Play");
        // The outer ones first: a new variant replaces the layers in it.
        for i in 0..self.all.len() {
            let c = &self.all[i];
            let lost = !is_there(d, c.node);
            if c.stale || lost {
                let now = if lost { at_path(d, c.frame, &c.path).filter(|n| self.all[i].html || is_instance(d, *n)) } else { Some(c.node) };
                self.all[i].stale = false;
                if let Some(n) = now {
                    self.all[i].node = n;
                    self.draw(d, i)
                }
            }
        }
        d.commit()
    }
    /// The items of a group: the ones with something on are on one at a time.
    fn gather(&mut self, d: &Doc, g: usize) {
        let items = self.all[g].items(d, "items");
        let mut n = 0;
        for k in items {
            // Each is a control, or holds one.
            let Some(i) = self.all.iter().position(|c| c.group.is_none() && !c.is_group() && (c.node == k || d.is_inside(c.node, k))) else { continue };
            self.all[i].group = Some((g, n));
            if self.all[g].choice.is_none() && self.all[i].flag(self.all[i].main_flag()) == Some(true) {
                self.all[g].choice = Some(n)
            }
            n += 1
        }
    }
    /// What was drawn since is taken back: those that were used are drawn again.
    pub fn redraw(&mut self) {
        for c in &mut self.all {
            c.stale |= c.used
        }
    }

    fn is_off(&self, i: usize) -> bool {
        let c = &self.all[i];
        c.off || c.flag("disabled") == Some(true) || c.group.is_some_and(|g| self.is_off(g.0))
    }
    /// How it looks now, among the looks it has.
    fn look(&self, i: usize) -> &'static str {
        let c = &self.all[i];
        let focus = self.focus == Some(i) && (self.by_key || c.field.is_some());
        // A field that is typed in shows it under the pointer too.
        let all = [("disabled", self.is_off(i)), ("focus", focus && c.field.is_some()), ("pressed", c.pressed), ("hover", c.hovered || c.pressed), ("focus", focus)];
        let has = |l: &str| l == "disabled" || c.is.looks.as_ref().is_some_and(|k| k.values.contains_key(l));
        all.iter().find(|(l, on)| *on && has(l)).map_or("rest", |l| l.0)
    }
    /// Draws a control as it was left.
    fn draw(&self, d: &mut Doc, i: usize) {
        let c = &self.all[i];
        if c.html {
            let said = c.field.as_ref().map_or("", |f| &f.text);
            return edit_field(d, c.node, FieldEdit::Value(said.to_string()));
        }
        let Some(main) = component_of(d, c.node) else { return };
        let Some(owner) = control_owner(d, main) else { return };
        let all = control_properties(d, owner);
        let of = |t: &Tie| all.iter().find(|p| p.id == t.property);
        let flags: Vec<(&Tie, &Property, bool)> = c.flags.iter().filter_map(|(r, on)| c.is.tied(r).and_then(|t| Some((t, of(t)?, c.is_on(r, *on))))).collect();
        // The variant it cannot do without, then the one of its look, which a set may not have.
        let mut must: Vec<(&str, &str)> = flags.iter().filter(|f| f.1.kind == PropertyKind::Variant).map(|(t, p, on)| (&*p.name, if *on { &*t.on } else { &*t.off })).filter(|v| !v.1.is_empty()).collect();
        let looks = c.is.looks.as_ref().and_then(|l| {
            let p = all.iter().find(|p| p.id == l.property)?;
            Some((&*p.name, l.values.get(self.look(i)).unwrap_or(&c.rest).as_str())).filter(|v| !v.1.is_empty())
        });
        let bare = must.clone();
        must.extend(looks);
        if !must.is_empty()
            && let Some(to) = closest(d, main, &must).or_else(|| closest(d, main, &bare)).filter(|to| *to != main)
        {
            let name = d.layer_name(c.node);
            if parts::swap(d, c.node, to) && d.layer_name(c.node) != name {
                d.set_attr(c.node, name::KALKA_NAME, &name)
            }
        }
        for (_, p, on) in flags.iter().filter(|f| f.1.kind == PropertyKind::Boolean) {
            if value_of(d, c.node, p) != on.to_string() {
                parts::set_property(d, c.node, &p.id, if *on { "true" } else { "false" });
            }
        }
        if let (Some(f), Some(t)) = (&c.field, c.is.tied(c.words())) {
            let said = if f.text.is_empty() { &f.hint } else { &f.text };
            if c.text_layer(d).is_some_and(|l| d.text_of(l) != *said) {
                parts::set_property(d, c.node, &t.property, said);
                d.follow()
            }
            if let Some(l) = c.text_layer(d).filter(|_| c.used) {
                // The spaces typed count, as they do in a field.
                place(d, l, &[("white-space", if c.kind() == "textarea" { "pre-wrap" } else { "pre" })])
            }
        }
        match c.kind() {
            "collapsible" => {
                if let Some(p) = c.part(d, "content") {
                    show(d, p, c.flag("open") == Some(true))
                }
            }
            "tabs" => {
                for (n, p) in c.items(d, "panels").into_iter().enumerate() {
                    show(d, p, c.choice == Some(n))
                }
            }
            "progress" => {
                if let Some(p) = c.part(d, "indicator") {
                    place(d, p, &[("width", &self.gone(i))])
                }
            }
            "slider" => {
                let gone = self.gone(i);
                let back = format!("translateX(-{gone})");
                // The thumb stays inside at both ends.
                let thumb = [("position", "absolute"), ("left", &*gone), ("transform", &*back)];
                let range = [("position", "absolute"), ("left", "0%"), ("width", &*gone)];
                for (role, css) in [("range", range), ("thumb", thumb)] {
                    let Some(p) = c.part(d, role) else { continue };
                    place(d, p, &css);
                    // It is placed from the edges of what holds it.
                    if let Some(up) = d.parent(p).filter(|u| matches!(&*d.look(*u, "position"), "" | "static")) {
                        d.set_style(up, "position", "relative")
                    }
                }
            }
            _ => {}
        }
    }
    /// How far a number is between its ends.
    fn gone(&self, i: usize) -> String {
        let (r, n) = (self.all[i].is.range, self.all[i].number);
        format!("{}%", (((n - r.min) / (r.max - r.min)).clamp(0.0, 1.0) * 1e4).round() / 100.0)
    }

    // ---- used

    /// The control a layer belongs to and what it is there, the innermost that does something first.
    /// `under` goes from the layer up to its frame.
    pub fn at(&self, d: &Doc, under: &[Id]) -> Option<(usize, Plays)> {
        under.iter().enumerate().find_map(|(n, id)| {
            self.all.iter().enumerate().filter(|(_, c)| under[n..].contains(&c.node)).find_map(|(i, c)| {
                let what = match c.kind() {
                    "progress" | "radioGroup" | "toggleGroup" | "accordion" => return None,
                    "tabs" => Plays::Tab(under.get(n + 1).filter(|up| c.part(d, "list") == Some(**up)).and_then(|up| d.layers(*up).position(|k| k == *id))?),
                    "collapsible" => (c.part(d, "trigger") == Some(*id)).then_some(Plays::Trigger)?,
                    "numberField" if c.part(d, "increment") == Some(*id) => Plays::More,
                    "numberField" if c.part(d, "decrement") == Some(*id) => Plays::Less,
                    _ => (c.node == *id).then_some(Plays::Whole)?,
                };
                Some((i, what))
            })
        })
    }
    /// Whether it answers now.
    pub fn is_usable(&self, i: usize) -> bool {
        !self.is_off(i)
    }
    /// Whether a click there puts a caret.
    pub fn takes_words(&self, (i, what): (usize, Plays)) -> bool {
        what == Plays::Whole && self.all[i].field.is_some()
    }
    /// The layers of a frame that answer a click, to show where they are.
    pub fn used_in(&self, d: &Doc, frame: Id) -> Vec<Id> {
        let mine = (0..self.all.len()).filter(|i| self.all[*i].frame == frame && !self.is_off(*i) && is_seen(d, self.all[*i].node));
        mine.flat_map(|i| match self.all[i].kind() {
            "tabs" => self.all[i].items(d, "list"),
            "collapsible" => self.all[i].part(d, "trigger").into_iter().collect(),
            "progress" | "radioGroup" | "toggleGroup" | "accordion" => vec![],
            _ => vec![self.all[i].node],
        }).collect()
    }
    /// The control that has the keyboard.
    pub fn focused(&self, d: &Doc, shown: &[Id]) -> Option<Id> {
        let i = self.focus?;
        let c = &self.all[i];
        (shown.contains(&c.frame) && !self.is_off(i) && is_there(d, c.node)).then_some(c.node)
    }
    /// The same when a key gave it the keyboard and it has no look of its own for that.
    pub fn bare_focus(&self, d: &Doc) -> Option<Id> {
        let c = &self.all[self.focus.filter(|_| self.by_key)?];
        (is_seen(d, c.node) && c.is.looks.as_ref().is_none_or(|l| !l.values.contains_key("focus"))).then_some(c.node)
    }
    /// The pointer is over these layers, held down or not.
    pub fn point(&mut self, under: &[Id], pressed: bool) {
        for c in &mut self.all {
            let on = under.contains(&c.node);
            // What was pressed stays so while the pointer is held.
            let down = on && pressed;
            if (on, down) != (c.hovered, c.pressed) {
                (c.hovered, c.pressed) = (on, down);
                if c.is.looks.is_some() {
                    c.touch()
                }
            }
        }
    }
    /// A press gives the keyboard to the control under it, or takes it from the one that has it.
    pub fn aim(&mut self, found: Option<(usize, Plays)>) {
        self.focus_on(found.map(|f| f.0).filter(|i| !self.is_off(*i)), false)
    }
    pub fn tap(&mut self, i: usize, what: Plays) {
        if self.is_off(i) {
            return;
        }
        let c = &mut self.all[i];
        match what {
            Plays::Tab(n) => {
                c.choice = Some(n);
                c.touch()
            }
            Plays::Trigger => self.flip(i),
            Plays::More => self.step(i, 1.0),
            Plays::Less => self.step(i, -1.0),
            Plays::Whole if matches!(c.kind(), "switch" | "toggle" | "checkbox" | "radio") => self.flip(i),
            Plays::Whole => {}
        }
    }
    /// Turns a control on or off, with its group.
    fn flip(&mut self, i: usize) {
        let c = &self.all[i];
        let (role, stays) = (c.main_flag(), c.kind() == "radio");
        let on = c.flag(role) == Some(true);
        let Some((g, nth)) = c.group else { return self.all[i].set_flag(role, stays || !on) };
        // A radio stays on; the others go off again.
        let to = (!on || stays).then_some(nth);
        self.all[g].choice = to;
        for c in self.all.iter_mut().filter(|c| c.group.is_some_and(|x| x.0 == g)) {
            let (role, on) = (c.main_flag(), to.is_some() && c.group.map(|x| x.1) == to);
            if c.flag(role) != Some(on) {
                c.set_flag(role, on)
            }
        }
    }
    fn step(&mut self, i: usize, by: f64) {
        let c = &mut self.all[i];
        c.settle(c.number + by * c.is.range.step)
    }

    /// The slider under a press, that the pointer then moves.
    pub fn slider(&self, under: &[Id]) -> Option<usize> {
        (0..self.all.len()).find(|i| self.all[*i].kind() == "slider" && under.contains(&self.all[*i].node) && !self.is_off(*i))
    }
    pub fn track(&self, d: &Doc, i: usize) -> Id {
        self.all[i].part(d, "track").unwrap_or(self.all[i].node)
    }
    /// Puts a slider at a part of its way, from 0 to 1.
    pub fn slide(&mut self, i: usize, t: f32) {
        let r = self.all[i].is.range;
        self.all[i].settle(r.min + f64::from(t.clamp(0.0, 1.0)) * (r.max - r.min))
    }

    // ---- the keyboard

    fn focus_on(&mut self, to: Option<usize>, by_key: bool) {
        let was = std::mem::replace(&mut self.focus, to);
        if was == to && self.by_key == by_key {
            return;
        }
        self.by_key = by_key;
        for i in [was, to].into_iter().flatten() {
            self.all[i].touch()
        }
        if let Some(i) = was.filter(|_| was != to) {
            self.read_number(i)
        }
    }
    /// Leaving a number settles it: what is no number gives back the one there was.
    fn read_number(&mut self, i: usize) {
        let c = &mut self.all[i];
        if c.kind() == "numberField" {
            let typed = c.field.as_ref().and_then(|f| f.text.trim().replace(',', ".").parse().ok()).filter(|n: &f64| n.is_finite());
            c.settle(typed.unwrap_or(c.number))
        }
    }
    /// The field being typed in: its layer of words, and what is typed.
    pub fn typing(&self, d: &Doc, shown: &[Id]) -> Option<(Id, &Field)> {
        let c = &self.all[self.focus?];
        let f = c.field.as_ref().filter(|_| shown.contains(&c.frame) && is_there(d, c.node))?;
        Some((c.text_layer(d).unwrap_or(c.node), f))
    }
    fn field(&mut self) -> Option<&mut Field> {
        self.all[self.focus?].field.as_mut()
    }
    /// Puts the caret before a character of the field being typed in; `extend` keeps where the selection
    /// started.
    pub fn put_caret(&mut self, at: usize, extend: bool) {
        if let Some(f) = self.field() {
            f.composed = 0..0;
            f.caret = f.text.char_indices().nth(at).map_or(f.text.len(), |c| c.0);
            if !extend {
                f.mark = f.caret
            }
        }
    }
    /// Selects the word around the caret, or its line.
    pub fn choose(&mut self, line: bool) {
        if let Some(f) = self.field() {
            f.choose(line)
        }
    }
    /// Letters being composed, in place of those before; empty when it ends.
    pub fn compose(&mut self, letters: &str) {
        if let Some(i) = self.focus.filter(|i| !self.is_off(*i))
            && let Some(f) = &mut self.all[i].field
        {
            f.compose(letters);
            self.all[i].touch()
        }
    }
    /// Writes in the field over what is selected. Says whether there is one.
    pub fn write(&mut self, typed: &str) -> bool {
        let Some(i) = self.focus.filter(|i| self.all[*i].field.is_some() && !self.is_off(*i)) else { return false };
        let c = &mut self.all[i];
        let one = if c.kind() == "textarea" { typed.replace("\r\n", "\n") } else { typed.replace(['\n', '\r'], " ") };
        if let Some(f) = &mut c.field {
            f.write(&one)
        }
        c.touch();
        true
    }
    /// The words selected in the field, for the clipboard; `cut` takes them away.
    pub fn copy(&mut self, cut: bool) -> Option<String> {
        let f = self.field()?;
        let out = f.text[f.chosen()].to_string();
        if cut && !out.is_empty() {
            self.write("");
        }
        Some(out)
    }
    /// A key for the control that has the keyboard, as browsers number it. Whether it took it.
    pub fn key(&mut self, d: &Doc, key: u32, with: With, shown: &[Id]) -> bool {
        if key == 9 {
            return self.next(d, with.shift, shown);
        }
        let Some(i) = self.focus.filter(|i| shown.contains(&self.all[*i].frame) && !self.is_off(*i)) else { return false };
        let by = match key {
            38 | 39 => 1.0,
            37 | 40 => -1.0,
            _ => 0.0,
        };
        let c = &mut self.all[i];
        match c.kind() {
            "numberField" if matches!(key, 38 | 40) => {
                self.read_number(i);
                self.step(i, by);
                true
            }
            "textField" | "textarea" | "numberField" => self.edit(i, key, with),
            "slider" if by != 0.0 => {
                self.step(i, by);
                true
            }
            "switch" | "toggle" | "checkbox" | "radio" | "collapsible" if matches!(key, 13 | 32) => {
                self.flip(i);
                true
            }
            "radio" if by != 0.0 && c.group.is_some() => {
                self.turn(d, i, if matches!(key, 39 | 40) { 1 } else { -1 });
                true
            }
            "tabs" if by != 0.0 => {
                let n = c.items(d, "list").len() as isize;
                if n > 0 {
                    // Tabs may stand one on the other: all four arrows turn them.
                    let to = c.choice.unwrap_or(0) as isize + if matches!(key, 39 | 40) { 1 } else { -1 };
                    c.choice = Some(to.rem_euclid(n) as usize);
                    c.touch()
                }
                true
            }
            _ => false,
        }
    }
    /// The next radio of a group, that takes the keyboard too.
    fn turn(&mut self, d: &Doc, i: usize, by: isize) {
        let Some((g, nth)) = self.all[i].group else { return };
        let all: Vec<usize> = (0..self.all.len()).filter(|k| self.all[*k].group.is_some_and(|x| x.0 == g) && !self.is_off(*k) && is_there(d, self.all[*k].node)).collect();
        let Some(at) = all.iter().position(|k| self.all[*k].group == Some((g, nth))) else { return };
        let to = all[(at as isize + by).rem_euclid(all.len() as isize) as usize];
        if self.all[to].flag("value") != Some(true) {
            self.flip(to)
        }
        self.focus_on(Some(to), true)
    }
    fn edit(&mut self, i: usize, key: u32, with: With) -> bool {
        let c = &mut self.all[i];
        let kind = c.kind();
        let Some(f) = &mut c.field else { return false };
        let some = f.mark != f.caret;
        let r = f.chosen();
        let to = match key {
            37 if some && !with.shift => r.start,
            39 if some && !with.shift => r.end,
            37 | 39 if with.words => f.word(key == 37),
            37 | 39 if with.command => f.edge(key == 37),
            37 | 39 => f.step(key == 37),
            36 | 35 if with.command => if key == 36 { 0 } else { f.text.len() },
            36 | 35 => f.edge(key == 36),
            38 | 40 => f.line(key == 38),
            65 if with.command => {
                (f.mark, f.caret) = (0, f.text.len());
                return true;
            }
            8 | 46 => {
                if !some {
                    f.mark = if with.words { f.word(key == 8) } else { f.step(key == 8) }
                }
                return self.write("");
            }
            13 => {
                if kind == "textarea" {
                    self.write("\n");
                } else {
                    self.read_number(i)
                }
                return true;
            }
            // Escape and what is held with Ctrl are for whoever plays; what is typed comes as words, and is
            // for nobody else.
            _ => return key != 27 && !with.command,
        };
        f.caret = to;
        if !with.shift {
            f.mark = to
        }
        true
    }
    /// Tab: to the next control of the frame on top, round and round.
    fn next(&mut self, d: &Doc, back: bool, shown: &[Id]) -> bool {
        let one = |i: &usize| {
            let c = &self.all[*i];
            // A group of radios is one stop, on the one that is on.
            let passed = c.kind() == "radio" && c.group.is_some_and(|(g, n)| n != self.all[g].choice.unwrap_or(0));
            shown.last() == Some(&c.frame) && !c.html && !c.is_group() && c.kind() != "progress" && !passed && !self.is_off(*i) && is_seen(d, c.node)
        };
        let all: Vec<usize> = (0..self.all.len()).filter(one).collect();
        if all.is_empty() {
            return false;
        }
        let to = match self.focus.and_then(|f| all.iter().position(|i| *i == f)) {
            Some(k) => (k + if back { all.len() - 1 } else { 1 }) % all.len(),
            None if back => all.len() - 1,
            None => 0,
        };
        self.focus_on(Some(all[to]), true);
        if let Some(f) = self.field() {
            (f.mark, f.caret) = (0, f.text.len())
        }
        true
    }
    /// The page gives the keyboard to an element, or takes it back: a field it has takes the words then.
    pub fn follow_page(&mut self, to: Option<Id>) {
        let to = (0..self.all.len()).find(|i| self.all[*i].html && Some(self.all[*i].node) == to && !self.is_off(*i));
        if to.is_some() || self.is_in_page() {
            self.focus_on(to, false);
            if let Some(f) = self.field().filter(|_| to.is_some()) {
                (f.mark, f.caret) = (0, f.text.len())
            }
        }
    }
    /// The field being typed in is an element of a written page, whose keys go from one to the next.
    pub fn is_in_page(&self) -> bool {
        self.focus.is_some_and(|i| self.all[i].html)
    }
    pub fn is_of_page(&self, i: usize) -> bool {
        self.all[i].html
    }
    /// Takes the keyboard from the control that has it.
    pub fn blur(&mut self) -> bool {
        let had = self.focus.is_some();
        self.focus_on(None, false);
        had
    }
}
fn is_seen(d: &Doc, id: Id) -> bool {
    is_there(d, id) && !d.up(id).any(|i| d.has_attr(i, name::HIDDEN))
}
fn show(d: &mut Doc, id: Id, on: bool) {
    if d.has_attr(id, name::HIDDEN) == on {
        if on { d.remove_attr(id, name::HIDDEN) } else { d.set_attr(id, name::HIDDEN, "") }
    }
}
fn place(d: &mut Doc, id: Id, css: &[(&str, &str)]) {
    if css.iter().any(|(n, v)| d.style(id, n) != *v) {
        d.set_styles(id, css)
    }
}
/// Of the variants with all of these values, the one most like a component: itself when it has them.
fn closest(d: &Doc, main: Id, wanted: &[(&str, &str)]) -> Option<Id> {
    let now = variant_values(d, main);
    let mut best: Option<(usize, Id)> = None;
    for k in variants(d, set_of(d, main)?) {
        let its = variant_values(d, k);
        if wanted.iter().any(|(n, v)| its.get(*n).is_none_or(|x| x != v)) {
            continue;
        }
        let same = now.iter().filter(|(n, v)| its.get(*n) == Some(v)).count();
        if best.is_none_or(|b| same > b.0) {
            best = Some((same, k))
        }
    }
    best.map(|b| b.1)
}
