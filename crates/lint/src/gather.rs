// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A design system made of what some screens are drawn with: their values become variables, their shadows
//! styles, what comes back in them components, and a page shows it all. The screens then follow it, and
//! look as they did.
use crate::check::{Page, check};
use crate::mend::{Mend, mend, safe_mends};
use crate::read::{What, held, is_plain_name, is_shown, paints, what, written_colors};
use crate::rule::{Rule, Setup};
use crate::system::marks;
use crate::{Fix, Issue};
use kalka_doc::{Doc, Id, NONE, name};
use kalka_parts::styles::{StyleUse, add_style, style_used, use_style};
use kalka_parts::variables::{Collection, VariableKind, Variables, number_of};
use kalka_style::effect::effects;
use kalka_style::flow::{corners, flow, gaps, padding};
use kalka_style::letters::letters;
use kalka_style::props::restyle;
use kalka_style::stroke::strokes;
use kalka_style::value::{show, to_px};
use kalka_style::{Effect, EffectKind, Flow, Place, Rgba, Said};
use std::collections::{HashMap, HashSet};

/// The page that shows a design system.
pub const PAGE: &str = "System";
/// More of a kind than this is no system.
const MOST: usize = 24;
const PILL: f32 = 9999.0;
const FULL: f32 = 1200.0;

/// What was made.
#[derive(Clone, Debug)]
pub struct Made {
    /// The page, among those of the document, and the frame on it.
    pub page: usize,
    pub frame: Id,
    pub colors: usize,
    pub sizes: usize,
    pub components: usize,
}

/// Values and how often each is used, the first found first.
struct Tally<T>(Vec<(T, usize)>);
impl<T: PartialEq> Tally<T> {
    fn add(&mut self, v: T) {
        match self.0.iter_mut().find(|x| x.0 == v) {
            Some(x) => x.1 += 1,
            None => self.0.push((v, 1)),
        }
    }
    /// The most used.
    fn best(mut self, most: usize) -> Vec<T> {
        self.0.sort_by_key(|x| std::cmp::Reverse(x.1));
        self.0.truncate(most);
        self.0.into_iter().map(|x| x.0).collect()
    }
}

struct Found {
    colors: Tally<u32>,
    sizes: Tally<i32>,
    spaces: Tally<i32>,
    rounds: Tally<i32>,
    full: bool,
    fonts: Tally<String>,
    shadows: Tally<Vec<Effect>>,
    /// The layers of the screens, but for those in a component or an instance.
    layers: Vec<Id>,
}
/// Lengths are told apart by the hundredth.
fn cents(v: f32) -> i32 {
    (v * 100.0).round() as i32
}
fn length(c: i32) -> String {
    show(c as f32 / 100.0, 2)
}

fn look(d: &Doc, screens: &[Id], rect: &dyn Fn(Id) -> Option<Place>) -> Found {
    let s = Said::of(d);
    let mut f = Found { colors: Tally(vec![]), sizes: Tally(vec![]), spaces: Tally(vec![]), rounds: Tally(vec![]), full: false, fonts: Tally(vec![]), shadows: Tally(vec![]), layers: vec![] };
    let mut todo: Vec<Id> = screens.iter().rev().copied().collect();
    while let Some(id) = todo.pop() {
        let w = what(d, id);
        if matches!(w, What::Component | What::Set | What::Instance) || d.has_attr(id, name::KALKA_LOCKED) {
            continue;
        }
        todo.extend(held(d, id).into_iter().rev());
        f.layers.push(id);
        if !is_shown(d, id) {
            continue;
        }
        let free = |names: &[&str]| s.last(id, names).is_some_and(|v| !v.1.contains("var("));
        for c in written_colors(s, id, &paints(s, id, w)).into_iter().filter(|c| c.color.a >= 1.0) {
            f.colors.add(c.color.bits())
        }
        if w == What::Text {
            let l = letters(s, id);
            if l.size > 0.0 && s.last(id, &["font-size"]).is_none_or(|v| !v.1.contains("var(")) {
                f.sizes.add(cents(l.size))
            }
        }
        if free(&["font-family"]) {
            f.fonts.add(s.raw(id, "font-family").trim().to_string())
        }
        if flow(s, id) != Flow::Free {
            let [across, down] = gaps(s, id);
            if free(&["gap", "grid-gap", "row-gap", "column-gap"]) {
                f.spaces.add(cents(if flow(s, id) == Flow::Column { down } else { across }))
            }
            if free(&["padding", "padding-block", "padding-inline", "padding-top", "padding-right", "padding-bottom", "padding-left"]) {
                let [t, r, b, l] = padding(s, id);
                // Once for the two sides that go together.
                for v in [Some(t), (b != t).then_some(b), (l != t).then_some(l), (r != l).then_some(r)].into_iter().flatten() {
                    f.spaces.add(cents(v))
                }
            }
        }
        let c = corners(s, id);
        if c[0] > 0.0 && c.iter().all(|x| *x == c[0]) && s.last(id, &["border-radius", "border-top-left-radius"]).is_some_and(|v| !v.1.contains(['%']) && !v.1.contains("var(")) {
            let round = rect(id).is_some_and(|r| c[0] * 2.0 >= r.w.min(r.h));
            if round || c[0] >= PILL { f.full = true } else { f.rounds.add(cents(c[0])) }
        }
        let all: Vec<Effect> = effects(s, id).into_iter().filter(|e| e.shown).collect();
        if !all.is_empty() && all.iter().all(|e| matches!(e.kind, EffectKind::Drop | EffectKind::Inner)) && style_used(d, id, StyleUse::Effect).is_none() && !s.raw(id, "box-shadow").contains("var(") && w != What::Text {
            f.shadows.add(all)
        }
    }
    f.spaces.0.retain(|x| x.0 > 0);
    f
}

/// Makes the design system of some frames, as one step to undo. `None` when they already follow one, or
/// have nothing to make one of. `rect` tells where layers are; `called` is what its frame is named.
pub fn make_system(d: &mut Doc, screens: &[Id], called: &str, rect: &dyn Fn(Id) -> Option<Place>) -> Option<Made> {
    let mut vars = Variables::of(d);
    if vars.broken {
        return None;
    }
    let found = look(d, screens, rect);
    let groups = alike(d, &found.layers, screens);
    let mut new = Fresh { c: vars.collections.iter().position(|c| c.name == COLLECTION), n: 0, vars: &mut vars };
    d.begin("Make design system");
    let colors = new.colors(d, found.colors);
    let sizes = new.sizes(d, found.sizes);
    let fonts = new.fonts(d, found.fonts);
    let spaces = new.lengths(d, found.spaces, "Space", "GAP", MOST / 2);
    let mut rounds = new.rounds(d, found.rounds);
    if found.full
        && let Some(id) = new.add(d, "Radius/full", VariableKind::Number, "9999px", &["CORNER_RADIUS"])
    {
        rounds.push(id)
    }
    let shadows = found.shadows.best(6);
    if new.n == 0 && shadows.is_empty() && groups.is_empty() {
        d.cancel();
        return None;
    }
    if new.n > 0 {
        vars.save(d, "Make design system");
    }

    // The screens follow the values: the checks know which layer has which.
    let setup = Setup { only: vec![Rule::Colors, Rule::Spacing, Rule::Radius, Rule::TextSize], ..Setup::default() };
    let mut bodies: Vec<Id> = screens.iter().filter_map(|s| Some(d.pages()[d.page_of(*s)?].body)).collect();
    bodies.dedup();
    let issues: Vec<Issue> = bodies.into_iter().flat_map(|body| check(d, Page { body, rect }, &setup, Some(screens))).collect();
    let mends: Vec<Mend> = safe_mends(&issues).into_iter().filter(|m| matches!(m.fix, Fix::Paint { .. } | Fix::Bind { .. })).collect();
    mend(d, &mends, |_, _| {});
    for id in &found.layers {
        let own = d.style(*id, "font-family").trim().to_string();
        if let Some(v) = fonts.iter().filter_map(|f| vars.get(f)).find(|v| v.values.first() == Some(&own)) {
            restyle(d, *id, &[("font-family", format!("var({})", v.prop))])
        }
    }
    let names = scale(shadows.len(), 0);
    let mut styles = vec![];
    for (e, size) in shadows.iter().zip(names) {
        let of = |d: &Doc, id: Id| effects(Said::of(d), id).into_iter().filter(|x| x.shown).eq(e.iter().cloned());
        let users: Vec<Id> = found.layers.iter().copied().filter(|id| style_used(d, *id, StyleUse::Effect).is_none() && what(d, *id) != What::Text && of(d, *id)).collect();
        let Some(first) = users.first() else { continue };
        let style = add_style(d, StyleUse::Effect, &format!("Shadow/{size}"), Some(*first));
        for id in &users[1..] {
            use_style(d, *id, StyleUse::Effect, Some(style))
        }
        styles.push(style)
    }

    // What shows it.
    let sheet = Sheet { vars: &vars, called };
    let html = sheet.html(&colors, &sizes, &fonts, &spaces, &rounds, &styles, d);
    let page = d.pages().iter().position(|p| p.name == PAGE && !p.internal).unwrap_or_else(|| d.add_page(PAGE));
    let body = d.pages()[page].body;
    let right = d.layers(body).map(|k| d.place(k).0 + FULL + 100.0).fold(0.0, f32::max);
    let frame = *d.read_layers(&html).first()?;
    d.insert(frame, body, NONE);
    d.set_place(frame, right, 0.0);
    let samples: Vec<Id> = d.walk(frame).filter(|i| d.layer_name(*i).starts_with("Shadow/")).collect();
    for (id, style) in samples.into_iter().zip(&styles) {
        use_style(d, id, StyleUse::Effect, Some(*style))
    }
    let mut components = 0;
    let shelf = d.walk(frame).find(|i| d.layer_name(*i) == "Parts");
    if let Some(shelf) = shelf {
        let mut taken: Vec<String> = kalka_parts::own_components(d).into_iter().map(|c| kalka_parts::component_name(d, c)).collect();
        for g in &groups {
            components += usize::from(component(d, g, shelf, &mut taken, rect))
        }
        if components == 0
            && let Some(p) = d.parent(shelf)
        {
            d.remove(p)
        }
    }
    d.commit();
    Some(Made { page, frame, colors: colors.len(), sizes: sizes.len(), components })
}

// ---- the variables

/// Variables being made, in a collection of their own, made with the first.
struct Fresh<'a> {
    vars: &'a mut Variables,
    c: Option<usize>,
    n: usize,
}
/// The collection they are made in; a later system goes in it too.
const COLLECTION: &str = "Design system";

impl Fresh<'_> {
    fn add(&mut self, d: &mut Doc, called: &str, kind: VariableKind, value: &str, scopes: &[&str]) -> Option<String> {
        if self.vars.all().any(|(c, v)| v.kind == kind && scopes.iter().all(|s| v.scopes.iter().any(|x| x == s)) && c.value(v, c.default_mode) == value) {
            return None;
        }
        let c = match self.c {
            Some(c) => c,
            None => {
                let c = self.vars.add_collection(d, COLLECTION);
                self.c = Some(c);
                c
            }
        };
        let free = self.vars.collections[c].free_name(called);
        let id = self.vars.add(d, c, &free, kind, value);
        if let Some(v) = self.vars.get_mut(&id) {
            v.scopes = scopes.iter().map(|s| s.to_string()).collect()
        }
        self.n += 1;
        Some(id)
    }
    /// Whether a number some variable is meant for already is one.
    fn has(&self, scope: &str, px: f32) -> bool {
        self.vars.all().any(|(c, v)| v.kind == VariableKind::Number && v.scopes.iter().any(|s| s == scope) && number_of(c.value(v, c.default_mode)).is_some_and(|n| n.1 != "rem" && (n.0 as f32 - px).abs() < 0.01))
    }
    fn colors(&mut self, d: &mut Doc, all: Tally<u32>) -> Vec<String> {
        let known: HashSet<u32> = self.vars.all().filter(|(_, v)| v.kind == VariableKind::Color).filter_map(|(c, v)| Some(Rgba::parse(c.value(v, c.default_mode))?.bits())).collect();
        let mut all: Vec<(String, u8, Rgba)> = all
            .best(MOST)
            .into_iter()
            .filter(|b| !known.contains(b))
            .map(|b| {
                let c = Rgba::of(b);
                let (family, step) = shade(c);
                (family.to_string(), step, c)
            })
            .collect();
        all.sort_by(|a, b| (&a.0, a.1).cmp(&(&b.0, b.1)));
        all.into_iter()
            .filter_map(|(family, step, c)| {
                let called = if step == u8::MAX { family } else { format!("{family}/{}", STEPS[step as usize]) };
                self.add(d, &called, VariableKind::Color, &c.css(), &[])
            })
            .collect()
    }
    /// Sizes are named around the most used of those one reads.
    fn sizes(&mut self, d: &mut Doc, all: Tally<i32>) -> Vec<String> {
        let base = all.0.iter().filter(|x| (1300..=1800).contains(&x.0)).max_by_key(|x| (x.1, -(x.0 - 1600).abs())).map(|x| x.0);
        let mut all = all.best(12);
        all.sort_unstable();
        let mid = base.or_else(|| all.iter().copied().min_by_key(|v| (v - 1600).abs()));
        let at = all.iter().position(|v| Some(*v) == mid).unwrap_or(0);
        let names = scale(all.len(), at);
        let new = all.into_iter().zip(names).filter_map(|(v, n)| if self.has("FONT_SIZE", v as f32 / 100.0) { None } else { self.add(d, &format!("Text size/{n}"), VariableKind::Number, &format!("{}px", length(v)), &["FONT_SIZE"]) });
        new.collect()
    }
    fn lengths(&mut self, d: &mut Doc, all: Tally<i32>, group: &str, scope: &str, most: usize) -> Vec<String> {
        let mut all = all.best(most);
        all.sort_unstable();
        all.retain(|v| !self.has(scope, *v as f32 / 100.0));
        // A point would begin a group in some tools.
        all.into_iter().filter_map(|v| self.add(d, &format!("{group}/{}", length(v).replace('.', "-")), VariableKind::Number, &format!("{}px", length(v)), &[scope])).collect()
    }
    fn rounds(&mut self, d: &mut Doc, all: Tally<i32>) -> Vec<String> {
        let mut all = all.best(6);
        all.sort_unstable();
        all.retain(|v| !self.has("CORNER_RADIUS", *v as f32 / 100.0));
        let names = scale(all.len(), all.len().saturating_sub(1) / 2);
        // With no text to read around, the middle one is `md`.
        all.into_iter().zip(names).filter_map(|(v, n)| self.add(d, &format!("Radius/{}", if n == "base" { "md" } else { n.as_str() }), VariableKind::Number, &format!("{}px", length(v)), &["CORNER_RADIUS"])).collect()
    }
    fn fonts(&mut self, d: &mut Doc, all: Tally<String>) -> Vec<String> {
        let all = all.best(6).into_iter().filter(|f| !matches!(f.as_str(), "inherit" | "initial" | "unset")).enumerate();
        all.filter_map(|(i, css)| {
            let first = kalka_style::letters::unquoted(kalka_style::value::list(&css).next().unwrap_or(""));
            let called = if i == 0 { "Font/Body".to_string() } else { format!("Font/{}", first.replace('/', "-")) };
            self.add(d, &called, VariableKind::Text, &css, &["FONT_FAMILY"])
        })
        .collect()
    }
}

/// Names for a row of sizes, the one at `base` being the usual one.
fn scale(n: usize, base: usize) -> Vec<String> {
    (0..n)
        .map(|i| match i as isize - base as isize {
            0 => "base".into(),
            1 => "lg".into(),
            2 => "xl".into(),
            -1 => "sm".into(),
            -2 => "xs".into(),
            k if k > 0 => format!("{}xl", k - 1),
            k => format!("{}xs", -k - 1),
        })
        .collect()
}

const STEPS: [&str; 11] = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"];
/// The name of a colour: its family, and how dark it is of `STEPS`; `u8::MAX` for white and black.
fn shade(c: Rgba) -> (&'static str, u8) {
    let [l, a, b] = c.lab();
    let strength = (a * a + b * b).sqrt();
    if l > 0.995 {
        return ("White", u8::MAX);
    }
    if l < 0.02 {
        return ("Black", u8::MAX);
    }
    // The palest and the darkest of a colour have little of it.
    let gray = strength < if l > 0.92 { 0.01 } else { 0.05 };
    let ends = if gray { [0.976, 0.949, 0.899, 0.787, 0.629, 0.5, 0.409, 0.325, 0.244, 0.17] } else { [0.945, 0.9, 0.828, 0.73, 0.63, 0.548, 0.484, 0.428, 0.379, 0.3] };
    let step = ends.iter().position(|x| l >= *x).unwrap_or(10) as u8;
    if gray {
        return ("Gray", step);
    }
    let turn = b.atan2(a).to_degrees().rem_euclid(360.0);
    const FAMILIES: [(f32, &str); 16] = [
        (17.0, "Rose"),
        (27.0, "Red"),
        (48.0, "Orange"),
        (75.0, "Amber"),
        (95.0, "Yellow"),
        (128.0, "Lime"),
        (150.0, "Green"),
        (165.0, "Emerald"),
        (185.0, "Teal"),
        (215.0, "Cyan"),
        (240.0, "Sky"),
        (262.0, "Blue"),
        (278.0, "Indigo"),
        (293.0, "Violet"),
        (305.0, "Purple"),
        (350.0, "Pink"),
    ];
    let far = |x: f32| {
        let gap = (x - turn).abs();
        gap.min(360.0 - gap)
    };
    let family = FAMILIES.iter().min_by(|x, y| far(x.0).total_cmp(&far(y.0))).map_or("Gray", |f| f.1);
    (family, step)
}

// ---- the components

/// The layers that come back, the outermost of each: a part of what comes back whole is not one more.
fn alike(d: &Doc, layers: &[Id], screens: &[Id]) -> Vec<Vec<Id>> {
    let s = Said::of(d);
    let is_part = |id: Id| {
        if what(d, id) != What::Frame || screens.contains(&id) || !is_shown(d, id) || d.is_artboard(id) {
            return false;
        }
        let kids = held(d, id).len();
        let drawn = paints(s, id, What::Frame).iter().any(|f| f.shown && f.opacity > 0.0) || !strokes(s, id).list.is_empty() || !effects(s, id).is_empty();
        kids > 0 && (kids > 1 || drawn)
    };
    let mut groups: HashMap<String, Vec<Id>> = HashMap::new();
    let mut of: HashMap<Id, String> = HashMap::new();
    for id in layers.iter().copied().filter(|i| is_part(*i)) {
        let m = marks(s, id);
        groups.entry(m.clone()).or_default().push(id);
        of.insert(id, m);
    }
    let mut out: Vec<(String, Vec<Id>)> = vec![];
    let mut inside: HashSet<Id> = HashSet::new();
    // From the outside in, as `layers` goes.
    for id in layers {
        if d.parent(*id).is_some_and(|p| inside.contains(&p)) {
            inside.insert(*id);
            continue;
        }
        let Some(m) = of.get(id) else { continue };
        let is_button = d.node(*id).tag() == "button";
        if groups.get(m).is_some_and(|g| g.len() > 1) || is_button {
            inside.insert(*id);
            match out.iter_mut().find(|g| g.0 == *m) {
                Some(g) => g.1.push(*id),
                None => out.push((m.clone(), vec![*id])),
            }
        }
    }
    let mut out: Vec<Vec<Id>> = out.into_iter().map(|g| g.1).filter(|g| g.len() > 1 || d.node(g[0]).tag() == "button").collect();
    out.sort_by_key(|g| std::cmp::Reverse(g.len()));
    out.truncate(MOST);
    out
}

/// Makes a component of the first of some layers, on the page of the system, and puts instances in the
/// place of them all.
fn component(d: &mut Doc, all: &[Id], shelf: Id, taken: &mut Vec<String>, rect: &dyn Fn(Id) -> Option<Place>) -> bool {
    let first = all[0];
    let called = name_of(d, first, taken);
    let new = d.copy(first);
    d.set_attr(new, name::KALKA_NAME, &called);
    let mut css: Vec<(&str, String)> = ["position", "left", "top", "right", "bottom", "margin", "margin-top", "margin-right", "margin-bottom", "margin-left", "flex", "flex-grow", "align-self", "grid-column", "grid-row"].map(|n| (n, String::new())).into();
    // What gave it its width is not there.
    if held(d, first).len() > 1
        && let Some(r) = rect(first)
    {
        css.push(("width", to_px(r.w.round())))
    }
    restyle(d, new, &css);
    if d.layers(new).any(|k| d.style(k, "position") == "absolute") {
        restyle(d, new, &[("position", "relative")])
    }
    d.insert(new, shelf, NONE);
    if !kalka_parts::make_component(d, new) {
        d.remove(new);
        return false;
    }
    d.follow();
    let mends: Vec<Mend> = all.iter().map(|id| Mend { node: *id, fix: Fix::Instance { component: new, name: called.clone() } }).collect();
    if mend(d, &mends, |_, _| {}) == 0 {
        d.remove(new);
        return false;
    }
    taken.push(called);
    true
}
fn name_of(d: &Doc, id: Id, taken: &[String]) -> String {
    let own = d.layer_name(id);
    let base = if !is_plain_name(&own) && own.chars().count() <= 40 && own != d.node(id).tag() {
        own.replace('/', "-")
    } else {
        match d.node(id).tag() {
            "button" => "Button",
            "a" => "Link",
            "li" => "Item",
            "article" => "Card",
            "nav" => "Navigation",
            _ if held(d, id).len() > 1 => "Card",
            _ => "Tag",
        }
        .into()
    };
    (1..).map(|n| if n == 1 { base.clone() } else { format!("{base} {n}") }).find(|n| !taken.contains(n)).unwrap_or_default()
}

// ---- the page

struct Sheet<'a> {
    vars: &'a Variables,
    called: &'a str,
}
fn safe(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&#39;")
}
const SMALL: &str = "font-size: 12px; line-height: 16px; color: #4b5563";
const LABEL: &str = "font-size: 13px; line-height: 18px; font-weight: 500";
fn text(called: &str, style: &str, words: &str) -> String {
    format!("<div data-kalka-name='{}' style='{style}'>{}</div>", safe(called), safe(words))
}
fn frame(called: &str, style: &str, inside: &str) -> String {
    format!("<div data-kalka-name='{}' style='display: flex; {style}'>{inside}</div>", safe(called))
}

impl Sheet<'_> {
    /// A name without its group, the property that holds it, and what it is worth.
    fn each<'a>(&'a self, ids: &'a [String]) -> impl Iterator<Item = (&'a str, &'a str, &'a str)> {
        ids.iter().filter_map(|id| {
            let v = self.vars.get(id)?;
            let c: &Collection = &self.vars.collections[self.vars.find(id)?.0];
            Some((v.name.as_str(), v.prop.as_str(), c.value(v, c.default_mode)))
        })
    }
    fn part(title: &str, how: &str, inside: String) -> String {
        if inside.is_empty() {
            return String::new();
        }
        let head = text("Title", "font-size: 20px; line-height: 28px; font-weight: 600", title);
        frame(title, "flex-direction: column; gap: 24px", &(head + &frame(if title == "Components" { "Parts" } else { "Values" }, how, &inside)))
    }
    #[allow(clippy::too_many_arguments)]
    fn html(&self, colors: &[String], sizes: &[String], fonts: &[String], spaces: &[String], rounds: &[String], shadows: &[Id], d: &Doc) -> String {
        let last = |n: &str| n.rsplit('/').next().unwrap_or(n).to_string();
        let row = "flex-wrap: wrap; gap: 16px";
        let column = "flex-direction: column; gap: 4px";
        let swatches: String = self
            .each(colors)
            .map(|(n, p, v)| frame(n, "flex-direction: column; gap: 4px; width: 120px", &(format!("<div data-kalka-name='Color' data-kalka-type='rectangle' style='height: 72px; margin-bottom: 4px; border-radius: 12px; border: 1px solid #0000001a; background: var({p})'></div>") + &text("Name", LABEL, n) + &text("Value", SMALL, &v.to_uppercase()))))
            .collect();
        let sizes: String = self
            .each(sizes)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .map(|(n, p, v)| {
                let side = frame("Size", &format!("{column}; width: 120px; flex-shrink: 0"), &(text("Name", LABEL, &last(n)) + &text("Value", SMALL, v)));
                frame(n, "align-items: center; gap: 24px", &(side + &text("Sample", &format!("font-size: var({p}); line-height: 1.25"), "The quick brown fox jumps over the lazy dog")))
            })
            .collect();
        let fonts: String = self
            .each(fonts)
            .map(|(n, p, v)| frame(n, "flex-direction: column; gap: 4px; padding: 24px; width: 220px; border-radius: 16px; background: #f4f4f5", &(text("Sample", &format!("font-family: var({p}); font-size: 48px; line-height: 60px"), "Aa") + &text("Name", LABEL, &kalka_style::letters::unquoted(kalka_style::value::list(v).next().unwrap_or(""))) + &text("Use", SMALL, &last(n)))))
            .collect();
        let bar = colors.iter().filter_map(|id| self.vars.get(id)).max_by(|a, b| strength(&a.values[0]).total_cmp(&strength(&b.values[0]))).map_or("#111827".to_string(), |v| format!("var({})", v.prop));
        let spaces: String = self
            .each(spaces)
            .map(|(n, p, v)| frame(n, "align-items: center; gap: 24px", &(text("Value", &format!("{SMALL}; width: 56px"), v) + &format!("<div data-kalka-name='Space' data-kalka-type='rectangle' style='width: var({p}); height: 16px; border-radius: 3px; background: {bar}'></div>"))))
            .collect();
        let rounds: String = self
            .each(rounds)
            .map(|(n, p, v)| frame(n, &format!("{column}; width: 88px"), &(format!("<div data-kalka-name='Corner' data-kalka-type='rectangle' style='width: 88px; height: 88px; margin-bottom: 4px; border: 1px solid #0000001a; border-radius: var({p}); background: #f4f4f5'></div>") + &text("Name", LABEL, &last(n)) + &text("Value", SMALL, if last(n) == "full" { "Round" } else { v }))))
            .collect();
        let shadows: String = shadows.iter().map(|s| d.layer_name(*s)).map(|n| frame(&n, "width: 180px; height: 112px; padding: 16px; border-radius: 12px; background: #ffffff", &text("Name", LABEL, &last(&n)))).collect();
        let head = frame("Head", "flex-direction: column; gap: 8px", &(text("Title", "font-size: 40px; line-height: 48px; font-weight: 700; letter-spacing: -0.8px", self.called) + &text("About", "font-size: 14px; line-height: 20px; color: #4b5563", "Made from the screens. Each value is a variable or a style, and the components are in use.")));
        let inside = [
            head,
            Self::part("Colors", row, swatches),
            Self::part("Text sizes", "flex-direction: column; gap: 20px", sizes),
            Self::part("Fonts", row, fonts),
            Self::part("Spacing", "flex-direction: column; gap: 8px", spaces),
            Self::part("Corner radius", row, rounds),
            Self::part("Shadows", "flex-wrap: wrap; gap: 32px", shadows),
            // A place for them: they come once the page is there.
            Self::part("Components", "flex-wrap: wrap; align-items: center; gap: 24px", " ".into()),
        ]
        .concat();
        frame(self.called, &format!("flex-direction: column; gap: 64px; width: {FULL}px; padding: 80px; box-sizing: border-box; background: #ffffff; color: #111827; font-family: Inter, sans-serif"), &inside)
    }
}
/// How far a colour is from grey.
fn strength(css: &str) -> f32 {
    Rgba::parse(css).map_or(0.0, |c| {
        let [_, a, b] = c.lab();
        a.hypot(b)
    })
}
