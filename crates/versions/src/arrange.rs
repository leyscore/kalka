// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What differs, put as a person would say it.
use crate::facts::{Fact, What, bare, fit, held};
use crate::pair::Pairs;
use crate::rules::{body, rules};
use kalka_doc::{Doc, Id, Kind, NONE, decls, name};
use kalka_parts::variables::Variables;
use kalka_parts::{component_around, component_of, instance_of, is_component, is_instance, is_set, source_of, styles::style_kind};
use std::collections::{HashMap, HashSet};

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Shift {
    Added,
    Removed,
    Changed,
}

/// A family of properties, as the panels name them.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
pub enum Family {
    /// For what came or went.
    Whole,
    Name,
    Component,
    Order,
    Position,
    Size,
    Layout,
    Fill,
    Stroke,
    Effects,
    Opacity,
    Radius,
    Text,
    Image,
    Shape,
    Visibility,
    Lock,
    Classes,
    Values,
    Modes,
    Description,
    Prototype,
    Other,
}
impl Family {
    pub fn label(self) -> &'static str {
        match self {
            Family::Whole => "",
            Family::Name => "Name",
            Family::Component => "Component",
            Family::Order => "Order",
            Family::Position => "Position",
            Family::Size => "Size",
            Family::Layout => "Auto layout",
            Family::Fill => "Fill",
            Family::Stroke => "Stroke",
            Family::Effects => "Effects",
            Family::Opacity => "Opacity",
            Family::Radius => "Corner radius",
            Family::Text => "Text",
            Family::Image => "Image",
            Family::Shape => "Shape",
            Family::Visibility => "Visibility",
            Family::Lock => "Lock",
            Family::Classes => "Classes",
            Family::Values => "Values",
            Family::Modes => "Modes",
            Family::Description => "Description",
            Family::Prototype => "Prototype",
            Family::Other => "Other properties",
        }
    }
}

#[derive(Clone, PartialEq, Debug)]
pub struct Part {
    pub family: Family,
    /// Their places in `Comparison::facts`.
    pub facts: Vec<usize>,
}

/// One layer, style, variable or page that differs.
#[derive(Clone, PartialEq, Debug)]
pub struct Difference {
    pub shift: Shift,
    pub name: String,
    /// The artboard or the component it is in, or the collection of a variable.
    pub of: String,
    pub parts: Vec<Part>,
    /// For what came or went: how many layers, or variables, are in it.
    pub inside: usize,
    /// The layer in each state, `NONE` where there is none.
    pub a: Id,
    pub b: Id,
}
impl Difference {
    pub fn facts(&self) -> impl Iterator<Item = usize> + '_ {
        self.parts.iter().flat_map(|p| p.facts.iter().copied())
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Shelf {
    Page,
    Components,
    Styles,
    Variables,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Section {
    pub shelf: Shelf,
    pub name: String,
    /// What changed of the page itself.
    pub page: Option<Difference>,
    pub list: Vec<Difference>,
}

fn of_css(p: &str) -> Family {
    let starts = |all: &[&str]| all.iter().any(|a| p.starts_with(a));
    match p {
        "left" | "top" | "right" | "bottom" | "inset" | "position" | "transform" | "rotate" | "z-index" => Family::Position,
        "width" | "height" | "min-width" | "min-height" | "max-width" | "max-height" | "aspect-ratio" => Family::Size,
        "color" | "fill" | "fill-opacity" | "background-clip" | "-webkit-background-clip" | "-webkit-text-fill-color" => Family::Fill,
        "box-shadow" | "text-shadow" | "filter" | "backdrop-filter" | "-webkit-backdrop-filter" => Family::Effects,
        "opacity" | "mix-blend-mode" => Family::Opacity,
        "visibility" => Family::Visibility,
        "line-height" | "letter-spacing" | "white-space" | "word-break" | "overflow-wrap" | "vertical-align" => Family::Text,
        "display" | "gap" | "row-gap" | "column-gap" | "order" => Family::Layout,
        "object-fit" | "object-position" => Family::Image,
        "clip-path" | "d" => Family::Shape,
        _ if p.contains("radius") || p.starts_with("corner") => Family::Radius,
        _ if starts(&["background"]) => Family::Fill,
        _ if starts(&["border", "outline", "stroke"]) => Family::Stroke,
        _ if starts(&["font", "text-", "list-style"]) => Family::Text,
        _ if starts(&["flex", "grid", "align", "justify", "place", "padding", "margin", "overflow"]) => Family::Layout,
        _ => Family::Other,
    }
}

fn of_prop(k: &str) -> Family {
    let l = k.to_lowercase();
    let has = |all: &[&str]| all.iter().any(|a| l.contains(a));
    if l == "symboldescription" {
        Family::Description
    } else if has(&["component", "instance", "slot"]) {
        Family::Component
    } else if has(&["interaction", "prototype", "scroll", "flow"]) {
        Family::Prototype
    } else if has(&["stroke", "dash"]) {
        Family::Stroke
    } else if has(&["fill", "gradient"]) {
        Family::Fill
    } else if has(&["effect", "shadow", "blur"]) {
        Family::Effects
    } else if has(&["text", "font", "letter", "line"]) {
        Family::Text
    } else if has(&["radius", "corner"]) {
        Family::Radius
    } else if has(&["layout", "grid", "padding", "sizing"]) {
        Family::Layout
    } else if has(&["vector", "point", "arc", "star", "boolean"]) {
        Family::Shape
    } else {
        Family::Other
    }
}

/// `Whole` for what says nothing by itself.
fn family(f: &Fact) -> Family {
    match &f.what {
        What::Style(p) => of_css(p),
        What::Prop(k) => of_prop(k),
        What::Words => Family::Text,
        What::Under | What::PageOrder => Family::Order,
        What::Place => Family::Position,
        What::PageName | What::Attr(name::KALKA_NAME) => Family::Name,
        What::Attr(name::HIDDEN) => Family::Visibility,
        What::Attr(name::KALKA_LOCKED) => Family::Lock,
        What::Attr(name::CLASS) => Family::Classes,
        What::Attr(name::KALKA_TYPE) => Family::Component,
        What::Attr(name::SRC) => Family::Image,
        What::Attr(name::STYLE | name::KALKA_ID | name::KALKA_PROPS) => Family::Whole,
        What::Attr(n) => match n.text() {
            "d" | "points" | "viewBox" | "viewbox" | "x" | "y" | "x1" | "x2" | "y1" | "y2" | "cx" | "cy" | "r" | "rx" | "ry" => Family::Shape,
            "alt" | "srcset" => Family::Image,
            "href" => Family::Prototype,
            t if t.starts_with("stroke") => Family::Stroke,
            "fill" => Family::Fill,
            _ => Family::Other,
        },
        What::Tag => Family::Other,
        _ => Family::Whole,
    }
}

/// The layer a node is told with: the text of its words, or itself.
fn holder(d: &Doc, id: Id) -> Id {
    d.up(id).find(|i| d.node(*i).kind() == Kind::Body || d.is_layer(*i) && d.parent(*i).is_none_or(|p| !d.is_text_layer(p))).unwrap_or(id)
}

/// Whose difference a fact is: a layer of the second state, or one of the first that it lacks.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Owner {
    New(Id),
    Old(Id),
}

fn owner(a: &Doc, b: &Doc, pairs: &Pairs, f: &Fact) -> Owner {
    if f.b != NONE {
        return Owner::New(holder(b, f.b));
    }
    let h = holder(a, f.a);
    if h == f.a { Owner::Old(h) } else { pairs.to(h).map_or(Owner::Old(h), Owner::New) }
}

struct Told {
    owner: Owner,
    shift: Shift,
    parts: Vec<Part>,
}

fn put(parts: &mut Vec<Part>, family: Family, i: usize) {
    match parts.iter_mut().find(|p| p.family == family) {
        Some(p) => p.facts.push(i),
        None => parts.push(Part { family, facts: vec![i] }),
    }
}

/// What a fact says, to know it again in a copy.
fn sign(b: &Doc, f: &Fact, on: Id) -> String {
    match &f.what {
        What::Style(p) => format!("{p}: {}", b.style(f.b, p)),
        What::Prop(k) => format!("{k}= {:?}", kalka_style::props::member(b, f.b, k)),
        What::Attr(n) => format!("[{n:?}={:?}]", b.node(f.b).attr(*n)),
        What::Tag => b.node(f.b).tag().into(),
        What::Words | What::Add | What::Remove | What::Under if f.b != on => format!("words {}", b.text_of(on)),
        w => format!("{w:?}"),
    }
}

pub(crate) fn arrange(a: &Doc, b: &Doc, pairs: &Pairs, facts: &[Fact]) -> Vec<Section> {
    let mut told: Vec<Told> = vec![];
    let mut by: HashMap<Owner, usize> = HashMap::new();
    let mut rest = vec![];
    let mut says: HashMap<Id, HashSet<String>> = HashMap::new();
    for (i, f) in facts.iter().enumerate() {
        if f.a == NONE && f.b == NONE {
            rest.push(i);
            continue;
        }
        let who = owner(a, b, pairs, f);
        let whole = match (&f.what, who) {
            (What::Add | What::PageAdd, Owner::New(o)) if o == f.b => Some(Shift::Added),
            (What::Remove | What::PageRemove, Owner::Old(_)) => Some(Shift::Removed),
            _ => None,
        };
        let family = match (whole, &f.what) {
            (Some(_), _) => Family::Whole,
            // What comes and goes in a sentence is its words.
            (None, What::Add | What::Remove) => Family::Text,
            (None, What::Under) if matches!(who, Owner::New(o) if o != f.b) => Family::Text,
            _ => family(f),
        };
        if let Owner::New(o) = who {
            says.entry(o).or_default().insert(sign(b, f, o));
        }
        let k = *by.entry(who).or_insert_with(|| {
            told.push(Told { owner: who, shift: whole.unwrap_or(Shift::Changed), parts: vec![] });
            told.len() - 1
        });
        if let Some(s) = whole {
            told[k].shift = s
        }
        put(&mut told[k].parts, family, i)
    }
    // What an instance took from its component is told once, with the component.
    let gone: HashSet<Id> = told.iter().filter_map(|t| if let Owner::Old(i) = t.owner { Some(i) } else { None }).collect();
    told.retain_mut(|t| match t.owner {
        Owner::Old(i) => !a.parent(i).is_some_and(|p| instance_of(a, p).is_some()) || !source_of(a, i).is_some_and(|s| gone.contains(&s) || pairs.to(s).is_none()),
        Owner::New(i) => {
            if instance_of(b, i).is_none() {
                return true;
            }
            let root = is_instance(b, i) && b.parent(i).is_none_or(|p| instance_of(b, p).is_none());
            if root && t.shift == Shift::Added {
                return true;
            }
            let Some(said) = (if root { component_of(b, i) } else { source_of(b, i) }).and_then(|s| says.get(&s)) else { return true };
            for p in &mut t.parts {
                // Where an instance stands and what it is called are its own.
                if !root || !matches!(p.family, Family::Position | Family::Name | Family::Visibility | Family::Order) {
                    p.facts.retain(|f| !said.contains(&sign(b, &facts[*f], i)))
                }
            }
            t.parts.retain(|p| !p.facts.is_empty());
            !t.parts.is_empty()
        }
    });
    // As they stand in the document; what went comes last.
    let turn: HashMap<Id, usize> = b.pages().iter().flat_map(|p| b.walk(p.body)).enumerate().map(|(i, n)| (n, i)).collect();
    told.sort_by_key(|t| match t.owner {
        Owner::New(i) => (0, turn.get(&i).copied().unwrap_or(usize::MAX)),
        Owner::Old(i) => (1, i as usize),
    });

    let section = |shelf, name: &str| Section { shelf, name: name.into(), page: None, list: vec![] };
    let mut pages: Vec<(Owner, Section)> = b.pages().iter().filter(|p| !p.internal).map(|p| (Owner::New(p.body), section(Shelf::Page, &p.name))).collect();
    pages.extend(a.pages().iter().filter(|p| !p.internal && pairs.to(p.body).is_none()).map(|p| (Owner::Old(p.body), section(Shelf::Page, &p.name))));
    let mut parts = section(Shelf::Components, "Components");
    let mut styles = section(Shelf::Styles, "Styles");
    for mut t in told {
        tidy(&mut t);
        let (d, id) = match t.owner {
            Owner::New(i) => (b, i),
            Owner::Old(i) => (a, i),
        };
        let Some(body) = d.up(id).last() else { continue };
        let page = pages.iter_mut().find(|p| match p.0 {
            Owner::New(x) => std::ptr::eq(d, b) && x == body || std::ptr::eq(d, a) && pairs.to(body) == Some(x),
            Owner::Old(x) => std::ptr::eq(d, a) && x == body,
        });
        let (old, new) = match t.owner {
            Owner::New(i) => (pairs.from(i).unwrap_or(NONE), i),
            Owner::Old(i) => (i, NONE),
        };
        let mut one = Difference { shift: t.shift, name: String::new(), of: String::new(), parts: t.parts, inside: 0, a: old, b: new };
        let count = |i: Id| d.walk(i).filter(|k| *k != i && holder(d, *k) == *k).count();
        if t.shift != Shift::Changed {
            one.inside = count(id)
        }
        if id == body {
            // A page the app keeps for itself has no line of its own.
            if let Some((_, s)) = page
                && !one.parts.is_empty()
            {
                one.name = s.name.clone();
                s.page = Some(one)
            }
            continue;
        }
        one.name = d.layer_name(id);
        let set = d.up(id).filter(|i| is_set(d, *i)).last();
        let component = set.or_else(|| component_around(d, id));
        if d.up(id).any(|i| style_kind(d, i).is_some()) {
            styles.list.push(one)
        } else if let Some(c) = component {
            if c != id {
                one.of = d.layer_name(c)
            }
            debug_assert!(is_component(d, c) || is_set(d, c));
            parts.list.push(one)
        } else if let Some((_, s)) = page {
            if let Some(b) = d.artboard_of(id).filter(|b| *b != id) {
                one.of = d.layer_name(b)
            }
            s.list.push(one)
        }
    }
    let mut out: Vec<Section> = vec![];
    for (_, mut s) in pages {
        // All a page that came or went holds goes with it.
        if let Some(p) = s.page.as_mut().filter(|p| p.shift != Shift::Changed) {
            let same = |l: &Difference| l.shift == p.shift;
            let more: Vec<usize> = s.list.iter().filter(|l| same(l)).flat_map(|l| l.facts()).collect();
            s.list.retain(|l| !same(l));
            p.parts[0].facts.extend(more)
        }
        if s.page.is_some() || !s.list.is_empty() {
            out.push(s)
        }
    }
    let mut vars = section(Shelf::Variables, "Variables");
    shared(a, b, facts, &rest, &mut styles, &mut vars);
    out.extend([parts, styles, vars].into_iter().filter(|s| !s.list.is_empty()));
    out
}

/// The parts in their order, without those that say nothing when others do.
fn tidy(t: &mut Told) {
    t.parts.sort_by_key(|p| p.family);
    if t.shift == Shift::Changed && t.parts.first().is_some_and(|p| p.family == Family::Whole) {
        let quiet = t.parts.remove(0);
        if let Some(p) = t.parts.first_mut() {
            p.facts.extend(quiet.facts)
        }
    }
    if t.shift != Shift::Changed && t.parts.len() > 1 {
        let all = t.parts.drain(..).flat_map(|p| p.facts).collect();
        t.parts.push(Part { family: Family::Whole, facts: all })
    }
}

/// The rules of a sheet, by their names and which one of that name each is.
type Texts = HashMap<(String, usize), String>;

/// Classes and variables.
fn shared(a: &Doc, b: &Doc, facts: &[Fact], rest: &[usize], styles: &mut Section, vars: &mut Section) {
    let difference = |shift, name: &str, of: &str, parts| Difference { shift, name: name.into(), of: of.into(), parts, inside: 0, a: NONE, b: NONE };
    let shift = |old: bool, new: bool| if !old { Shift::Added } else if !new { Shift::Removed } else { Shift::Changed };
    let whole = |i: usize| vec![Part { family: Family::Whole, facts: vec![i] }];
    let read = |d: &Doc, file: &str| -> Texts {
        let css = d.sheets().iter().find(|s| s.file == file).map(|s| s.css.clone()).unwrap_or_default();
        rules(&css).into_iter().map(|r| ((r.0, r.1), css[r.2].to_string())).collect()
    };
    let mut sheets: HashMap<&str, [Texts; 2]> = HashMap::new();
    let mut all: Option<[Variables; 2]> = None;
    let mut told: HashMap<(Shift, String), usize> = HashMap::new();
    for i in rest.iter().copied() {
        match &facts[i].what {
            What::Rule(file, name, nth) => {
                let [x, y] = sheets.entry(file).or_insert_with(|| [read(a, file), read(b, file)]);
                let k = (name.clone(), *nth);
                let (o, n) = (x.get(&k), y.get(&k));
                let s = shift(o.is_some(), n.is_some());
                let mut parts = vec![];
                if let (Some(o), Some(n)) = (o, n) {
                    let (p, q): (Vec<_>, Vec<_>) = (decls(body(o)).collect(), decls(body(n)).collect());
                    for d in p.iter().filter(|d| !q.contains(d)).chain(q.iter().filter(|d| !p.contains(d))) {
                        let family = if name.starts_with('@') { Family::Other } else { of_css(d.0) };
                        if parts.iter().all(|p: &Part| p.family != family) {
                            put(&mut parts, family, i)
                        }
                    }
                    parts.sort_by_key(|p| p.family);
                    if parts.is_empty() {
                        put(&mut parts, Family::Other, i)
                    }
                }
                styles.list.push(difference(s, name, "", if parts.is_empty() { whole(i) } else { parts }))
            }
            What::Collection(id) => {
                let [x, y] = all.get_or_insert_with(|| [Variables::of(a), Variables::of(b)]);
                let of = |v: &Variables| v.collections.iter().find(|c| c.id == *id).cloned();
                let (o, n) = (of(x), of(y));
                let s = shift(o.is_some(), n.is_some());
                let name = n.as_ref().or(o.as_ref()).map_or(String::new(), |c| c.name.clone());
                let mut parts = whole(i);
                if let (Some(o), Some(n)) = (&o, &n) {
                    let (o, n) = (bare(o), bare(n));
                    parts.clear();
                    if o.name != n.name {
                        put(&mut parts, Family::Name, i)
                    }
                    if (&o.modes, o.default_mode) != (&n.modes, n.default_mode) {
                        put(&mut parts, Family::Modes, i)
                    }
                    if parts.is_empty() {
                        put(&mut parts, Family::Other, i)
                    }
                } else {
                    told.insert((s, id.clone()), vars.list.len());
                }
                vars.list.push(difference(s, &name, "", parts))
            }
            What::Variable(id) => {
                let [x, y] = all.get_or_insert_with(|| [Variables::of(a), Variables::of(b)]);
                let (o, n) = (held(x, id), held(y, id));
                let s = shift(o.is_some(), n.is_some());
                let Some((c, v)) = n.or(o) else { continue };
                // Those of a collection that came or went are told with it.
                if let Some(k) = told.get(&(s, c.id.clone())) {
                    vars.list[*k].inside += 1;
                    vars.list[*k].parts[0].facts.push(i);
                    continue;
                }
                let mut parts = whole(i);
                if let (Some((k, o)), Some((c, n))) = (o, n) {
                    let o = fit(k, o, c);
                    parts.clear();
                    for (family, differs) in [(Family::Name, o.name != n.name), (Family::Values, o.values != n.values || o.kind != n.kind), (Family::Description, o.description != n.description)] {
                        if differs {
                            put(&mut parts, family, i)
                        }
                    }
                    if parts.is_empty() {
                        put(&mut parts, Family::Other, i)
                    }
                }
                vars.list.push(difference(s, &v.name, &c.name, parts))
            }
            _ => {}
        }
    }
}
