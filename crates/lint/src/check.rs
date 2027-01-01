// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The checks themselves: one walk through a page that asks every rule at each layer.
use crate::read::{What, is_described, chroma, contrast, held, is_plain_name, is_shown, name_words, over, paints, seen_color, what, written_colors};
use crate::rule::{Level, Preset, Rule, Setup};
use crate::system::{Known, System};
use crate::{Detail, Fix, Issue};
use kalka_doc::{Doc, Id, name};
use kalka_style::effect::effects;
use kalka_style::paint::backgrounds;
use kalka_style::flow::{corners, floats, flow, gaps, padding, sizing};
use kalka_style::letters::letters;
use kalka_style::look::turn;
use kalka_style::value::{px, show};
use std::collections::HashSet;
use kalka_style::{Case, EffectKind, Fill, Flow, Kind, Letters, Measure, Place, Rgba, Said, Sizing};

/// The page to check, and where its layers are on the canvas: `None` for one that is not laid out.
#[derive(Clone, Copy)]
pub struct Page<'a> {
    pub body: Id,
    pub rect: &'a dyn Fn(Id) -> Option<Place>,
}

/// What the rules know of what holds a layer.
#[derive(Clone, Copy)]
struct Around {
    /// 1 for what is right on the page.
    level: usize,
    /// It is in a component, a set or an instance.
    part: bool,
    /// It is in something to press.
    control: bool,
    turned: bool,
    /// The colour behind it, when there is one.
    back: Option<Rgba>,
    /// The layer right on the page it is in.
    board: Id,
}
/// Something to press, and where it is.
#[derive(Clone, Copy)]
struct Target {
    id: Id,
    board: Id,
    at: Place,
}

struct Check<'a> {
    s: Said<'a>,
    page: Page<'a>,
    setup: &'a Setup,
    system: System,
    out: Vec<Issue>,
    targets: Vec<Target>,
}

/// What is wrong on a page; `within` keeps what is in some layers only, judged as they stand there.
pub fn check(d: &Doc, page: Page, setup: &Setup, within: Option<&[Id]>) -> Vec<Issue> {
    let mut w = Walk::new(d, page.body, setup);
    w.go(d, page.rect, || true);
    let mut out = w.end();
    if let Some(all) = within {
        out.retain(|i| all.iter().any(|a| i.node == *a || d.is_inside(i.node, *a)))
    }
    out
}

/// A check that stops and goes on, for a window that has frames to draw meanwhile. The document must not
/// change before its end.
pub struct Walk {
    body: Id,
    setup: Setup,
    system: Option<System>,
    /// Not a call in a call: a page can hold layers without end.
    todo: Vec<(Id, Around)>,
    out: Vec<Issue>,
    targets: Vec<Target>,
}
impl Walk {
    pub fn new(d: &Doc, body: Id, setup: &Setup) -> Walk {
        let start = Around { level: 1, part: false, control: false, turned: false, back: None, board: kalka_doc::NONE };
        let todo = held(d, body).into_iter().rev().map(|k| (k, Around { board: k, ..start })).collect();
        let system = System::of(Said::of(d), setup.level_of(Rule::Copies).is_some());
        Walk { body, setup: setup.clone(), system: Some(system), todo, out: vec![], targets: vec![] }
    }
    /// Goes on for as long as `more` says so, asked now and then. Tells whether it is over.
    pub fn go(&mut self, d: &Doc, rect: &dyn Fn(Id) -> Option<Place>, mut more: impl FnMut() -> bool) -> bool {
        let page = Page { body: self.body, rect };
        let system = self.system.take().unwrap_or_default();
        let mut c = Check { s: Said::of(d), page, setup: &self.setup, system, out: std::mem::take(&mut self.out), targets: std::mem::take(&mut self.targets) };
        let mut n = 0;
        while let Some((id, around)) = self.todo.pop() {
            if let Some(inside) = c.layer(id, around) {
                self.todo.extend(held(d, id).into_iter().rev().map(|k| (k, inside)))
            }
            n += 1;
            if n % 32 == 0 && !more() {
                break;
            }
        }
        if self.todo.is_empty() {
            c.near()
        }
        (self.system, self.out, self.targets) = (Some(c.system), c.out, c.targets);
        self.todo.is_empty()
    }
    pub fn end(self) -> Vec<Issue> {
        self.out
    }
}

fn num(n: f32) -> String {
    show(n, 2)
}
const PILL: f32 = 9999.0;

impl<'a> Check<'a> {
    fn asks(&self, r: Rule) -> bool {
        self.setup.level_of(r).is_some()
    }
    fn is(&self, p: Preset) -> bool {
        self.setup.preset == p
    }
    /// Says something of a layer, when the rule applies. What is given back can still take a fix.
    fn say(&mut self, rule: Rule, node: Id, detail: Detail, why: String, how: impl Into<String>) -> Option<&mut Issue> {
        let level: Level = self.setup.level_of(rule)?;
        let nth = self.out.iter().rev().take_while(|i| i.node == node).filter(|i| i.rule == rule).count();
        self.out.push(Issue { rule, level, node, nth, name: self.s.doc.layer_name(node), detail, system: false, why, how: how.into(), fix: None, offer: None });
        self.out.last_mut()
    }

    /// Where a layer is in what holds it, or on the page. One that is not laid out has what it says.
    fn place(&self, id: Id) -> Place {
        let d = self.s.doc;
        let Some(r) = (self.page.rect)(id) else {
            let of = |n: &str| px(&self.s.get(id, n)).unwrap_or(0.0);
            return Place { x: of("left"), y: of("top"), w: of("width"), h: of("height") };
        };
        if d.is_artboard(id) {
            let (x, y) = d.place(id);
            return Place { x, y, ..r };
        }
        let up = d.parent(id).and_then(|p| (self.page.rect)(p)).unwrap_or_default();
        Place { x: r.x - up.x, y: r.y - up.y, ..r }
    }

    /// Judges a layer; gives what the layers in it have around them, unless they are left out.
    fn layer(&mut self, id: Id, around: Around) -> Option<Around> {
        let (s, d) = (self.s, self.s.doc);
        let w = what(d, id);
        let kids = held(d, id);
        let called = d.layer_name(id);
        let r = self.place(id);
        let shown = is_shown(d, id);
        let coats = paints(s, id, w);
        let frame = matches!(w, What::Frame | What::Component);
        let free = !around.part && !d.has_attr(id, name::KALKA_LOCKED);
        let turned = around.turned || turn(s, id) != 0.0;

        self.colors(id, &coats);
        // A dot or a line of a drawing needs no name.
        if is_plain_name(&called) && !(matches!(w, What::Rectangle | What::Ellipse | What::Drawing) && r.w.max(r.h) < 24.0) {
            self.say(Rule::Names, id, Detail::None, format!("\"{called}\" does not say what this layer is for"), "Give it a name that says its role");
        }
        if frame && kids.len() > 1 && flow(s, id) == Flow::Free && kids.iter().any(|k| floats(s, *k)) {
            self.say(Rule::Layout, id, Detail::Layers(kids.len()), format!("The {} layers of this frame are placed by hand", kids.len()), "Lay the frame out as a row, a column or a grid");
        }
        if frame && kids.len() > 1 && self.asks(Rule::Order) && flow(s, id) == Flow::Free {
            self.order(id, &kids, free)
        }
        if frame && self.asks(Rule::Spacing) {
            self.spaces(id)
        }
        if (frame || matches!(w, What::Instance | What::Rectangle)) && self.asks(Rule::Radius) {
            self.rounds(id, r)
        }
        if shown && !around.part && matches!(w, What::Frame | What::Instance) && !self.system.heights.is_empty() && self.asks(Rule::Height) {
            self.height(id, w, r, &called)
        }
        let set = (w == What::Text).then(|| letters(s, id));
        if let Some(l) = &set {
            // A text may have a box of its own colour, as a button made of words alone.
            let boxed = s.last(id, &["background-clip", "-webkit-background-clip"]).is_none_or(|c| c.1 != "text");
            let back = if boxed { seen_color(&backgrounds(s, id), around.back) } else { around.back };
            self.text(id, l, &coats, back)
        }
        let control = is_control(&called);
        if shown && !turned && (control || matches!(d.node(id).tag(), "a" | "button")) && let Some(at) = (self.page.rect)(id) {
            self.targets.push(Target { id, board: around.board, at })
        }
        if control && !around.control && (frame || matches!(w, What::Ellipse | What::Instance | What::Rectangle)) {
            let least = if self.is(Preset::Recommended) { 24.0 } else { 44.0 };
            if (r.w < least || r.h < least) && (self.page.rect)(id).is_some() {
                self.say(Rule::Target, id, Detail::Size { w: r.w, h: r.h }, format!("Only {} by {} pixels to press", num(r.w), num(r.h)), format!("Make it at least {least} by {least} pixels, with padding if it must look small"));
            }
        }
        if !shown
            && let Some(i) = self.say(Rule::Hidden, id, Detail::None, "This layer is hidden".into(), "Delete it, unless a component shows it in some state")
            && free
        {
            i.offer = Some(Fix::Delete)
        }
        // Only the first level too deep: what is in it follows.
        if around.level == 7 {
            self.say(Rule::Deep, id, Detail::Levels(7), "This layer is 7 levels deep; 6 are enough".into(), "Remove frames that only hold one layer, or make a component");
        }
        if w == What::Frame && d.children(id).next().is_none() && r.w.min(r.h) > 1.0 && !called.to_lowercase().contains("spacer") && !coats.iter().any(|f| f.shown && f.opacity > 0.0) {
            self.say(Rule::Empty, id, Detail::None, "This frame has no layer and no fill".into(), "Delete it, or put in it what it was meant for");
        }
        if !turned {
            self.pixels(id, w, r)
        }
        if w == What::Group
            && let Some(i) = self.say(Rule::Groups, id, Detail::None, "A group cannot lay out its layers".into(), "Turn it into a frame")
            && free
        {
            i.offer = Some(Fix::ToFrame)
        }
        if shown || self.asks(Rule::EffectStyle) {
            self.glows(id, w, r, &called, shown)
        }
        if let Some(l) = &set {
            if d.layers(id).next().is_some() && d.text_of(id).chars().count() > 1 {
                self.say(Rule::Mixed, id, Detail::None, "Parts of this text have looks of their own".into(), "Split it into several texts, or give it one look");
            }
            if shown {
                self.eyebrow(id, l);
                self.heading(id, l, r)
            }
        }
        if w == What::Frame && !around.part && !kids.is_empty() && self.asks(Rule::Copies) {
            self.copies(id, &called)
        }
        if shown && d.node(id).tag_name() == name::IMG && kalka_style::props::member(d, id, "fills").is_none() {
            self.picture(id)
        }
        // A picture with something on it is what is behind that.
        let picture = d.node(id).tag_name() == name::IMG || kids.is_empty() && w != What::Text && around.level > 1 && coats.iter().any(|f| f.shown && f.kind == Kind::Image);
        if shown
            && picture
            && !is_described(d, id)
            && let Some(i) = self.say(Rule::Described, id, Detail::None, "Nothing says what this image shows".into(), "Describe it in a sentence, or say it is decorative")
        {
            i.offer = Some(Fix::Decorative)
        }
        (w != What::Instance && !kids.is_empty()).then(|| Around {
            level: around.level + 1,
            part: around.part || matches!(w, What::Component | What::Set),
            control: around.control || control,
            turned,
            back: seen_color(&coats, around.back),
            board: around.board,
        })
    }

    /// Colours written out that a variable has.
    fn colors(&mut self, id: Id, coats: &[Fill]) {
        if self.system.tints.is_empty() || !self.asks(Rule::Colors) {
            return;
        }
        // A see-through colour would become opaque with the variable.
        for c in written_colors(self.s, id, coats).into_iter().filter(|c| c.color.a >= 1.0) {
            let part = if c.stroke { "stroke" } else { "fill" };
            let Some((variable, name)) = self.system.tints.get(&c.color.bits()).cloned() else {
                self.shade(id, c.color, c.stroke, c.at);
                continue;
            };
            let detail = Detail::Color { variable: name.clone(), color: c.color, stroke: c.stroke };
            if let Some(i) = self.say(Rule::Colors, id, detail, format!("The {part} {} is the variable \"{name}\"", c.color.css()), format!("Give the {part} the variable")) {
                i.system = true;
                i.fix = Some(Fix::Paint { stroke: c.stroke, at: c.at, variable, name, was: None })
            }
        }
    }

    /// A colour so near one of a variable that it was meant to be it.
    fn shade(&mut self, id: Id, color: Rgba, stroke: bool, at: usize) {
        // Two colours this far apart in OKLab are told apart side by side, hardly from one screen to another.
        const NEAR: f32 = 0.03;
        let lab = color.lab();
        let far = |o: &[f32; 3]| lab.iter().zip(o).map(|(a, b)| (a - b).powi(2)).sum::<f32>().sqrt();
        let Some((_, variable, name)) = self.system.shades.iter().filter(|x| far(&x.0) < NEAR).min_by(|a, b| far(&a.0).total_cmp(&far(&b.0))).cloned() else { return };
        let part = if stroke { "stroke" } else { "fill" };
        let detail = Detail::Color { variable: name.clone(), color, stroke };
        if let Some(i) = self.say(Rule::Colors, id, detail, format!("The {part} {} is almost the variable \"{name}\"", color.css()), format!("Give the {part} the variable")) {
            i.system = true;
            i.offer = Some(Fix::Paint { stroke, at, variable, name, was: Some(color) })
        }
    }

    /// Something to press, or to write in, of another height than its component.
    fn height(&mut self, id: Id, w: What, r: Place, called: &str) {
        let d = self.s.doc;
        let known: Vec<f32> = if w == What::Instance {
            let Some(c) = kalka_parts::component_of(d, id) else { return };
            let family = kalka_parts::set_of(d, c).map_or_else(|| vec![c], |set| kalka_parts::variants(d, set));
            let all = &self.system.heights;
            if !all.iter().any(|h| h.0 == c && h.1.iter().any(|w| is_control(w) || is_field(w))) {
                return;
            }
            all.iter().filter(|h| family.contains(&h.0)).map(|h| h.2).collect()
        } else {
            // Drawn by hand, its name says which component it stands for.
            let words = name_words(called);
            self.system.heights.iter().filter(|h| h.1.iter().any(|x| (is_control(x) || is_field(x)) && words.iter().any(|w| **w == **x))).map(|h| h.2).collect()
        };
        // Half a pixel is how it is laid out. What is far larger only shares the name.
        let Some(near) = nearest(r.h, known.into_iter()).filter(|n| (n - r.h).abs() > 0.5 && r.h < n * 2.0) else { return };
        let fixed = sizing(self.s, id, false) == Sizing::Fixed;
        if let Some(i) = self.say(Rule::Height, id, Detail::Pixels(r.h), format!("It is {} pixels high, its component {}", num(r.h), num(near)), "Give it the height of the component") {
            i.system = true;
            i.offer = fixed.then(|| Fix::Set(vec![("height", near)]))
        }
    }

    /// Holds a number to the variables meant for it: one with that value can be given, and nothing
    /// moves; else the nearest is offered.
    fn hold(&mut self, rule: Rule, id: Id, (css, label): (&'static str, &str), value: f32, known: &[Known], detail: Detail) {
        let v = num(value);
        // Every full corner looks the same.
        let same = |k: &&Known| (k.value - value).abs() < 0.01 || rule == Rule::Radius && k.value >= PILL;
        if let Some(k) = known.iter().find(same) {
            if let Some(i) = self.say(rule, id, detail, format!("The {label} of {v} pixels is the variable \"{}\"", k.name), "Give it the variable") {
                i.system = true;
                i.fix = Some(Fix::Bind { css, variable: k.id.clone(), name: k.name.clone(), value: (k.value - value).abs().ge(&0.01).then_some(k.value) })
            }
            return;
        }
        let near = nearest(value, known.iter().map(|k| k.value)).and_then(|n| known.iter().find(|k| k.value == n));
        let how = near.map(|k| format!("The nearest is \"{}\", {} pixels", k.name, num(k.value))).unwrap_or_default();
        if let Some(i) = self.say(rule, id, detail, format!("No variable has the {label} of {v} pixels"), how) {
            i.system = true;
            i.offer = near.map(|k| Fix::Bind { css, variable: k.id.clone(), name: k.name.clone(), value: Some(k.value) })
        }
    }

    /// Layers placed by hand that are read in another order than they are seen: line after line, from the left.
    fn order(&mut self, id: Id, kids: &[Id], free: bool) {
        let (s, d) = (self.s, self.s.doc);
        // Each is held to the others below.
        if kids.len() > 300 {
            return;
        }
        let Some(at) = kids.iter().map(|k| if is_shown(d, *k) { (self.page.rect)(*k) } else { Some(Place::default()) }).collect::<Option<Vec<Place>>>() else { return };
        let is_read = |k: Id| d.walk(k).any(|i| d.is_layer(i) && (d.is_text_layer(i) || is_control(&d.layer_name(i))));
        let mut slots: Vec<usize> = (0..kids.len()).filter(|i| is_shown(d, kids[*i])).collect();
        if by_lines(&slots, &at) == slots {
            return;
        }
        slots.retain(|i| is_read(kids[*i]));
        let seen = by_lines(&slots, &at);
        if seen == slots {
            return;
        }
        let mut new: Vec<usize> = (0..kids.len()).collect();
        for (to, from) in slots.iter().zip(&seen) {
            new[*to] = *from
        }
        // The last one is drawn on top: what overlaps stays as it is.
        let over = |a: Place, b: Place| a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        if new.iter().enumerate().any(|(i, a)| new[i + 1..].iter().any(|b| b < a && over(at[*a], at[*b]))) {
            return;
        }
        let moved = slots.iter().zip(&seen).filter(|x| x.0 != x.1).count();
        let still = seen.iter().all(|i| floats(s, kids[*i]));
        if let Some(i) = self.say(Rule::Order, id, Detail::Layers(moved), format!("{moved} layers of this frame are not read in the order they are seen"), "Put them in the order they are read, from the top left")
            && free
            && still
        {
            i.fix = Some(Fix::Order(new.into_iter().map(|i| kids[i]).collect()))
        }
    }

    /// Things to press whose room for a finger is shared with another one.
    fn near(&mut self) {
        let mut all = std::mem::take(&mut self.targets);
        if !self.asks(Rule::Near) {
            return;
        }
        let d = self.s.doc;
        // A menu is not pressed, what is in it is.
        let holders: HashSet<Id> = all.iter().flat_map(|t| d.up(t.id).skip(1).take_while(|u| *u != self.page.body)).collect();
        all.retain(|t| !holders.contains(&t.id));
        let least: f32 = if self.is(Preset::Recommended) { 24.0 } else { 44.0 };
        let room = |p: Place| {
            let (w, h) = (p.w.max(least), p.h.max(least));
            Place { x: p.x - (w - p.w) / 2.0, y: p.y - (h - p.h) / 2.0, w, h }
        };
        // How far one is past the other, each way; under 0 when they share some of it.
        let apart = |a: Place, b: Place| ((a.x - b.x - b.w).max(b.x - a.x - a.w), (a.y - b.y - b.h).max(b.y - a.y - a.h));
        all.sort_by(|a, b| a.board.cmp(&b.board).then(room(a.at).y.total_cmp(&room(b.at).y)));
        let mut told: HashSet<Id> = HashSet::new();
        for (i, a) in all.iter().enumerate() {
            let ra = room(a.at);
            for b in all[i + 1..].iter().take_while(|b| b.board == a.board && room(b.at).y < ra.y + ra.h - 0.01) {
                let (x, y) = apart(ra, room(b.at));
                let (gx, gy) = apart(a.at, b.at);
                // One on the other is a layer above, such as an open menu.
                if x > -0.01 || y > -0.01 || gx < 0.0 && gy < 0.0 {
                    continue;
                }
                // Told once, of the smaller one.
                let (one, other) = if a.at.w * a.at.h < b.at.w * b.at.h { (a, b) } else { (b, a) };
                if !told.insert(one.id) {
                    continue;
                }
                let (gap, name) = (gx.max(gy).max(0.0), d.layer_name(other.id));
                self.say(Rule::Near, one.id, Detail::Near { name: name.clone(), gap }, format!("Only {} pixels from \"{name}\"", num(gap)), format!("Leave more room between them, or make each {least} by {least} pixels"));
            }
        }
    }

    fn spaces(&mut self, id: Id) {
        let s = self.s;
        let f = flow(s, id);
        if f == Flow::Free {
            return;
        }
        let [across, down] = gaps(s, id);
        // The room between two layers along the frame.
        let (gap, own) = if f == Flow::Column { (down, "row-gap") } else { (across, "column-gap") };
        let css = if across != down || s.last(id, &[own]).is_some() { own } else { "gap" };
        let [t, r, b, l] = padding(s, id);
        let all: [(&'static str, &'static str, f32, &[&str]); 5] = [
            (css, "gap", gap, &["gap", "grid-gap", own]),
            ("padding-top", "top", t, &["padding", "padding-block", "padding-top"]),
            ("padding-right", "right", r, &["padding", "padding-inline", "padding-right"]),
            ("padding-bottom", "bottom", b, &["padding", "padding-block", "padding-bottom"]),
            ("padding-left", "left", l, &["padding", "padding-inline", "padding-left"]),
        ];
        let known = self.system.space.clone();
        for (css, side, value, said) in all.into_iter().filter(|a| a.2 > 0.0) {
            let detail = Detail::Space { side, value };
            let label = if side == "gap" { "gap".to_string() } else { format!("{side} padding") };
            if !known.is_empty() {
                if s.last(id, said).is_some_and(|v| !v.1.contains("var(")) {
                    self.hold(Rule::Spacing, id, (css, &label), value, &known, detail)
                }
                continue;
            }
            let past = value % 4.0;
            if value == 1.0 || value == 2.0 || past < 0.01 || past > 3.99 {
                continue;
            }
            if let Some(i) = self.say(Rule::Spacing, id, detail, format!("The {label} of {} pixels is not a multiple of 4", num(value)), "Take the nearest step of the scale") {
                let floor = (value / 4.0).floor() * 4.0;
                i.offer = nearest(value, [1.0, 2.0, floor, floor + 4.0].into_iter().filter(|n| *n > 0.0)).map(|n| Fix::Set(vec![(css, n)]))
            }
        }
    }

    fn rounds(&mut self, id: Id, r: Place) {
        const SCALE: [f32; 9] = [2.0, 4.0, 6.0, 8.0, 12.0, 16.0, 20.0, 24.0, 32.0];
        let s = self.s;
        let all = corners(s, id);
        let value = all[0];
        let said = s.last(id, &["border-radius", "border-top-left-radius"]).map_or("", |v| v.1);
        if value <= 0.0 || all.iter().any(|c| *c != value) || said.contains('%') || said.contains("var(") {
            return;
        }
        let full = value * 2.0 >= r.w.min(r.h);
        if !self.system.round.is_empty() {
            // A full corner is only for a box as round already, which keeps its look.
            let known: Vec<Known> = self.system.round.iter().filter(|k| if full { k.value >= PILL || k.value == value } else { k.value < PILL }).cloned().collect();
            if full && known.is_empty() {
                return;
            }
            return self.hold(Rule::Radius, id, ("border-radius", "corner radius"), value, &known, Detail::Pixels(value));
        }
        if value >= PILL || SCALE.contains(&value) {
            return;
        }
        if let Some(i) = self.say(Rule::Radius, id, Detail::Pixels(value), format!("The corner radius of {} pixels is on no scale", num(value)), "Take the nearest step of the scale") {
            i.offer = if full { Some(PILL) } else { nearest(value, SCALE.into_iter()) }.map(|n| Fix::Set(vec![("border-radius", n)]))
        }
    }

    /// The size, the colour and the variables of a text.
    fn text(&mut self, id: Id, l: &Letters, coats: &[Fill], back: Option<Rgba>) {
        let s = self.s;
        let bound = |n: &str| s.last(id, &[n]).is_some_and(|v| v.1.contains("var("));
        if !self.system.letters.is_empty() && l.size > 0.0 && !bound("font-size") && self.asks(Rule::TextSize) {
            let known = self.system.letters.clone();
            self.hold(Rule::TextSize, id, ("font-size", "text size"), l.size, &known, Detail::Pixels(l.size))
        }
        if let (Some(back), Some(f)) = (back, coats.iter().find(|f| f.shown && f.kind == Kind::Solid)) {
            let ink = over(f.ink(), back);
            // Rounded down: one just short of enough must not read as enough.
            let ratio = (contrast(ink, back) * 100.0).floor() / 100.0;
            // Large letters are read with less, as WCAG counts them.
            let least = if l.size >= 24.0 || l.size >= 18.66 && l.weight >= 700.0 { 3.0 } else { 4.5 };
            if ratio < least {
                self.say(Rule::Contrast, id, Detail::Contrast { ratio, ink, back }, format!("The contrast is {} to 1; this text needs {}", num(ratio), num(least)), "Make the text or what is behind it darker or lighter");
            }
        }
        if self.system.types && !bound("font-size") && !bound("font-family") && s.doc.text_of(id).chars().count() > 2 {
            self.say(Rule::TextVariable, id, Detail::None, "This text follows no variable".into(), "Give its size or its font a variable");
        }
        if l.size < 12.0
            && let Some(i) = self.say(Rule::SmallText, id, Detail::Pixels(l.size), format!("Text of {} pixels is hard to read", num(l.size)), "Make it 12 pixels or more")
        {
            i.offer = Some(Fix::Set(vec![("font-size", 12.0)]))
        }
    }

    /// Lengths that fall between two pixels. Those the layout or the text gives are not mended: rounding
    /// them would not last.
    fn pixels(&mut self, id: Id, w: What, r: Place) {
        let (s, d) = (self.s, self.s.doc);
        let free = floats(s, id);
        let (mut off, mut set) = (vec![], vec![]);
        for (label, css, v) in [("X", "left", r.x), ("Y", "top", r.y), ("W", "width", r.w), ("H", "height", r.h)] {
            // Far from the middle of the canvas a place has fewer decimals.
            if (v - v.round()).abs() < 0.01_f32.max(v.abs() * 1e-6) {
                continue;
            }
            off.push((label, v));
            let own = match css {
                "left" | "top" => free && (d.is_artboard(id) || px(&s.get(id, css)).is_some()),
                _ => sizing(s, id, css == "width") == Sizing::Fixed && px(&s.get(id, css)).is_some(),
            };
            if own {
                set.push((css, v.round()))
            }
        }
        if off.is_empty() {
            return;
        }
        let said: Vec<String> = off.iter().map(|(l, v)| format!("{l} {}", num(*v))).collect();
        // What a drawing is made of lines up with the rest of it: one part rounded alone would leave it.
        let up = d.parent(id).filter(|p| *p != self.page.body).map(|p| what(d, p));
        let is_piece = matches!(w, What::Drawing | What::Joined) || matches!(up, Some(What::Group | What::Joined));
        if let Some(i) = self.say(Rule::Pixels, id, Detail::Geometry(off), format!("Between two pixels: {}", said.join(", ")), "Round to whole pixels")
            && !is_piece
            && !set.is_empty()
        {
            i.fix = Some(Fix::Set(set))
        }
    }

    fn glows(&mut self, id: Id, w: What, r: Place, called: &str, shown: bool) {
        let (s, d) = (self.s, self.s.doc);
        let all: Vec<_> = effects(s, id).into_iter().filter(|e| e.shown).collect();
        if all.is_empty() {
            return;
        }
        let shared = kalka_parts::styles::style_used(d, id, kalka_parts::styles::StyleUse::Effect).is_some() || ["box-shadow", "text-shadow", "filter", "backdrop-filter"].iter().any(|n| s.raw(id, n).contains("var("));
        if !shared {
            self.say(Rule::EffectStyle, id, Detail::None, "This effect belongs to no style".into(), "Make a style of it and use it again");
        }
        if !shown || !matches!(w, What::Frame | What::Component | What::Instance | What::Rectangle) {
            return;
        }
        let glow = all.iter().find(|e| e.kind == EffectKind::Drop && e.radius >= 4.0 && e.color.a >= 0.1 && chroma(e.color) > 0.15);
        let is_button = match d.node(id).tag() {
            "button" => true,
            "a" => r.h <= 80.0,
            _ => name_words(called).iter().any(|w| matches!(&**w, "btn" | "button" | "cta")),
        };
        if let Some(e) = glow.filter(|_| is_button) {
            self.say(Rule::Glow, id, Detail::Pixels(e.radius), "This button stands on a colored shadow".into(), "Take the shadow away, or make it a light grey");
        }
    }

    fn copies(&mut self, id: Id, called: &str) {
        let s = self.s;
        if let Some((component, name)) = self.system.copied(s, id).cloned() {
            if let Some(i) = self.say(Rule::Copies, id, Detail::Component(name.clone()), format!("\"{called}\" looks like the component \"{name}\" and does not follow it"), "Put an instance in its place") {
                i.system = true;
                i.offer = Some(Fix::Instance { component, name })
            }
            return;
        }
        // A name alone says little, so only Strict goes by it.
        const PARTS: [&str; 24] =
            ["avatar", "badge", "btn", "button", "card", "chip", "dialog", "dropdown", "field", "footer", "header", "icon", "input", "item", "label", "menu", "modal", "nav", "popover", "row", "sidebar", "tab", "tag", "tooltip"];
        if self.is(Preset::Strict) && flow(s, id) != Flow::Free && name_words(called).first().is_some_and(|w| PARTS.contains(&&**w)) {
            self.say(Rule::Copies, id, Detail::None, format!("\"{called}\" has the name of a component and is a frame"), "Make a component of it, or use the one there is");
        }
    }

    fn picture(&mut self, id: Id) {
        let src = self.s.doc.attr(id, name::SRC).trim();
        let small = src.get(..src.len().min(6)).unwrap_or("").to_ascii_lowercase();
        if ["http:", "https:", "data:", "blob:"].iter().any(|p| small.starts_with(p)) || src.contains("assets/") {
            return;
        }
        let (detail, why) = if src.is_empty() { (Detail::None, "This image has no address".into()) } else { (Detail::Source(src.into()), format!("Nothing is at \"{src}\"")) };
        self.say(Rule::Picture, id, detail, why, "Put a real picture there, or do without");
    }

    /// A large heading set so tight that its letters or its lines touch.
    fn heading(&mut self, id: Id, l: &Letters, r: Place) {
        if l.size < 40.0 {
            return;
        }
        let hundredths = |v: f32| (v * 100.0).round() / 100.0;
        let gap = in_ems(l.spacing, l.size);
        if gap < -0.032
            && let Some(i) = self.say(Rule::Heading, id, Detail::Pixels(l.size), format!("The letters are {}em closer than usual", num(-hundredths(gap))), "Stay above -0.03em")
        {
            i.offer = Some(Fix::Set(vec![("letter-spacing", hundredths(l.size * -0.03))]))
        }
        let line = in_ems(l.line, l.size);
        // Lines only touch where there are two.
        if l.line.1 != Measure::Auto
            && r.h > line * l.size * 1.5
            && line < 0.948
            && let Some(i) = self.say(Rule::Heading, id, Detail::Pixels(l.size), format!("The lines are {} apart for letters of 1", num(hundredths(line))), "Stay above 0.95")
        {
            i.offer = Some(Fix::Set(vec![("line-height", (l.size * 0.95 - 0.001).ceil())]))
        }
    }

    /// A small label in spaced capitals above a heading.
    fn eyebrow(&mut self, id: Id, l: &Letters) {
        if !self.asks(Rule::Eyebrow) || l.size > 14.0 || in_ems(l.spacing, l.size) < 0.05 {
            return;
        }
        let d = self.s.doc;
        let said = d.text_of(id);
        let of = |f: fn(char) -> bool| said.chars().filter(|c| f(*c)).count();
        if said.chars().count() > 48 || l.case != Case::Upper && (of(char::is_uppercase) < 2 || of(char::is_lowercase) > 0) {
            return;
        }
        let Some(under) = self.text_under(id).filter(|u| letters(self.s, *u).size >= l.size * 1.6) else { return };
        let heading: String = d.text_of(under).trim().chars().take(40).collect();
        self.say(Rule::Eyebrow, id, Detail::None, format!("\"{}\" is a small label in spaced capitals above \"{heading}\"", said.trim()), "Remove it, or say it in a sentence under the heading");
    }
    /// The text read right under a layer, where layers stack; what only wraps one counts as it.
    fn text_under(&self, id: Id) -> Option<Id> {
        let d = self.s.doc;
        let mut above = id;
        loop {
            let holder = d.parent(above)?;
            if holder != self.page.body && matches!(flow(self.s, holder), Flow::Row | Flow::Grid) {
                return None;
            }
            let shown: Vec<Id> = held(d, holder).into_iter().filter(|k| is_shown(d, *k)).collect();
            let at = shown.iter().position(|k| *k == above)?;
            if let Some(next) = shown.get(at + 1) {
                return d.walk(*next).find(|i| d.is_layer(*i) && d.is_text_layer(*i) && d.up(*i).take_while(|u| *u != holder).all(|u| is_shown(d, u)));
            }
            if shown.len() != 1 || holder == self.page.body {
                return None;
            }
            above = holder
        }
    }
}

/// Of the size of the letters.
fn in_ems((n, m): (f32, Measure), size: f32) -> f32 {
    if m == Measure::Percent { n / 100.0 } else { n / size.max(0.01) }
}
/// Whether a name says a layer is pressed or typed in.
fn is_control(called: &str) -> bool {
    const CONTROLS: [&str; 18] = ["action", "btn", "button", "checkbox", "chip", "close", "cta", "dismiss", "dropdown", "input", "link", "menu", "radio", "select", "switch", "tab", "tag", "toggle"];
    name_words(called).iter().any(|w| CONTROLS.contains(&&**w) || w.strip_suffix("es").or(w.strip_suffix('s')).is_some_and(|w| CONTROLS.contains(&w)) || w.strip_suffix('s').is_some_and(|w| CONTROLS.contains(&w)))
}
/// Whether a word is what one writes in is called.
fn is_field(word: &str) -> bool {
    matches!(word, "field" | "textfield" | "search" | "searchbar")
}
/// Places in the order they are read: line after line, each from the left.
fn by_lines(all: &[usize], at: &[Place]) -> Vec<usize> {
    let mut left = all.to_vec();
    left.sort_by(|a, b| at[*a].y.total_cmp(&at[*b].y));
    let mut out = Vec::with_capacity(left.len());
    while let Some(first) = left.first().map(|i| at[*i]) {
        // Beside the first of the line for half of its height at least; a column down the page is no line.
        let beside = |p: &Place| {
            let (low, high) = (p.h.min(first.h), p.h.max(first.h));
            (p.y + p.h).min(first.y + first.h) - p.y.max(first.y) >= low / 2.0 && high <= low * 4.0
        };
        let (mut line, mut rest): (Vec<usize>, Vec<usize>) = left.iter().partition(|i| beside(&at[**i]));
        if line.is_empty() {
            line.push(rest.remove(0))
        }
        line.sort_by(|a, b| at[*a].x.total_cmp(&at[*b].x));
        out.extend(line);
        left = rest
    }
    out
}
/// The number nearest to `v`; the larger one when two are as near.
fn nearest(v: f32, all: impl Iterator<Item = f32>) -> Option<f32> {
    all.min_by(|a, b| (a - v).abs().total_cmp(&(b - v).abs()).then(b.total_cmp(a)))
}
